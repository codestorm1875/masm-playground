const table = text => new Map(text.trim().split('\n').map(line => { const [names, ...rest] = line.split('|').map(s => s.trim()); return names.split(' ').map(n => [n, rest]); }).flat());

const REGISTERS = table(`
eax | Extended Accumulator Register | The main register for arithmetic. MUL and DIV use it automatically, and procedures normally return their result in it. WriteInt and WriteDec print it, and ReadInt puts the number typed here.
ebx | Extended Base Register | A general-purpose register, often used to hold the base address of an array. Procedures are expected to give it back unchanged.
ecx | Extended Counter Register | The counter. LOOP subtracts 1 from it and jumps until it reaches 0. REP repeats a string instruction ECX times.
edx | Extended Data Register | Works with EAX: MUL puts the upper half of the answer here and DIV puts the remainder here. Irvine32 text procedures such as WriteString expect the address of the text in it.
esi | Extended Source Index | Usually holds the address you are reading from when walking through an array or string. MOVSB, LODSB and CMPSB read from it.
edi | Extended Destination Index | Usually holds the address you are writing to. MOVSB and STOSB write to it, and SCASB searches from it.
ebp | Extended Base Pointer (frame pointer) | Marks a fixed place in the current procedure's stack frame. Parameters are found above it, from [ebp+8], and local variables below it, from [ebp-4]. ESP moves with every PUSH, but EBP stays put.
esp | Extended Stack Pointer | Holds the address of the top of the stack, which is the last value pushed. PUSH and CALL subtract 4 from it. POP and RET add 4.
eip | Extended Instruction Pointer | Holds the address of the next instruction to run. You can't change it with MOV. Jumps, CALL and RET change it for you.
efl | Flags register (EFLAGS) | All the flags packed into one 32-bit number. Each flag is a single bit. CMP, TEST and arithmetic set them, and conditional jumps read them.
ax | Lower 16 bits of EAX | Changing AX changes the lower half of EAX and leaves the upper half alone.
bx | Lower 16 bits of EBX | Changing BX changes the lower half of EBX and leaves the upper half alone.
cx | Lower 16 bits of ECX | Changing CX changes the lower half of ECX and leaves the upper half alone.
dx | Lower 16 bits of EDX | Changing DX changes the lower half of EDX and leaves the upper half alone.
al | Lowest 8 bits of EAX | Holds one byte, such as a character. ReadChar and WriteChar use it.
bl | Lowest 8 bits of EBX | Holds one byte.
cl | Lowest 8 bits of ECX | Holds one byte. Shifts and rotates can take their count from it.
dl | Lowest 8 bits of EDX | Holds one byte. Gotoxy reads the column from it.
ah | Bits 8 to 15 of EAX | The upper byte of AX. 8-bit DIV leaves its remainder here.
bh | Bits 8 to 15 of EBX | The upper byte of BX.
ch | Bits 8 to 15 of ECX | The upper byte of CX.
dh | Bits 8 to 15 of EDX | The upper byte of DX. Gotoxy reads the row from it.
si | Lower 16 bits of ESI | The 16-bit half of the source index.
di | Lower 16 bits of EDI | The 16-bit half of the destination index.
bp | Lower 16 bits of EBP | The 16-bit half of the base pointer.
sp | Lower 16 bits of ESP | The 16-bit half of the stack pointer.
cs | Code Segment | Selects the segment instructions are read from. 32-bit Windows sets it up, so you rarely touch it.
ds | Data Segment | Selects the segment your variables are in. 32-bit Windows sets it up, so you rarely touch it.
ss | Stack Segment | Selects the segment the stack is in. 32-bit Windows sets it up, so you rarely touch it.
es | Extra Segment | Used with EDI by string instructions. In 32-bit Windows it covers the same memory as DS.
fs | FS segment | Windows uses it to find information about the running thread, such as exception handlers.
gs | GS segment | An extra segment that 32-bit programs rarely use.
st | Floating-point stack | The FPU keeps numbers in a stack of 8 registers, 80 bits each on a real processor (64 in this playground). ST(0) is the top, and new values push the others down.
`);

const FLAGS = table(`
cf | Carry Flag | Set when an unsigned result doesn't fit: a carry out of the top bit when adding, or a borrow when subtracting. | JC, JB and JA read it
zf | Zero Flag | Set when the result is exactly 0. After CMP, it means the two values were equal. | JE, JZ and JNE read it
sf | Sign Flag | A copy of the result's top bit, so it is set when the result is negative as a signed number. | JS, JL and JG read it
of | Overflow Flag | Set when a signed result doesn't fit, for example 127 + 1 in a byte. | JO, JL and JG read it
pf | Parity Flag | Set when the lowest byte of the result has an even number of 1 bits. | JP reads it. Rarely needed
af | Auxiliary Carry Flag | Set when there is a carry out of the lowest 4 bits. | Used by decimal instructions such as DAA and AAA
df | Direction Flag | Controls string instructions: 0 moves forward through memory, 1 moves backward. | CLD clears it, STD sets it
`);

const NONE = 'Flags: not changed';
const ALL = 'Flags: sets CF, ZF, SF, OF, PF and AF from the result';
const LOGIC = 'Flags: sets ZF, SF and PF, and clears CF and OF';
const INSTRUCTIONS = table(`
mov | Move | Copies the second operand into the first. The source keeps its value. Both can't be memory. | ${NONE}
add | Add | Adds the second operand to the first and keeps the answer in the first. | ${ALL}
sub | Subtract | Subtracts the second operand from the first and keeps the answer in the first. | ${ALL}
adc | Add with carry | Adds both operands plus the carry flag. Used to add numbers bigger than 32 bits in pieces. | ${ALL}
sbb | Subtract with borrow | Subtracts the second operand and the carry flag from the first. | ${ALL}
cmp | Compare | Subtracts the second operand from the first, throws the answer away and only keeps the flags. A conditional jump usually follows. | ${ALL}
inc | Increment | Adds 1. | Flags: like ADD, but CF is not changed
dec | Decrement | Subtracts 1. | Flags: like SUB, but CF is not changed
neg | Negate | Changes the sign, so 5 becomes -5 (two's complement). | Flags: CF is 0 only if the value was 0, and the others follow the result
and | Bitwise AND | Keeps a bit only where both operands have a 1. Handy for clearing bits. | ${LOGIC}
or | Bitwise OR | Sets a bit where either operand has a 1. Handy for setting bits. | ${LOGIC}
xor | Bitwise exclusive OR | Sets a bit where the operands differ. "xor eax, eax" is a common way to make a register 0. | ${LOGIC}
not | Bitwise NOT | Flips every bit. | ${NONE}
test | Test bits | Does an AND, throws the answer away and only keeps the flags. "test eax, eax" checks for zero or negative. | ${LOGIC}
mul | Unsigned multiply | Multiplies EAX by the operand. The 64-bit answer goes in EDX:EAX. With a byte it uses AL and AX, and with a word AX and DX:AX. | Flags: CF and OF are set if the upper half is needed
imul | Signed multiply | With one operand it works like MUL but signed. With two or three operands the answer goes in the first one. | Flags: CF and OF are set if the answer didn't fit
div | Unsigned divide | Divides EDX:EAX by the operand. EAX gets the quotient and EDX the remainder. Clear EDX first, or the program may crash. | Flags: undefined afterwards
idiv | Signed divide | Divides EDX:EAX by the operand. EAX gets the quotient and EDX the remainder. Use CDQ first to fill EDX. | Flags: undefined afterwards
cdq | Convert doubleword to quadword | Fills EDX with copies of EAX's sign bit, getting EDX:EAX ready for IDIV. | ${NONE}
cwd | Convert word to doubleword | Fills DX with copies of AX's sign bit. | ${NONE}
cbw | Convert byte to word | Sign-extends AL into AX. | ${NONE}
cwde | Convert word to doubleword | Sign-extends AX into EAX. | ${NONE}
lea | Load effective address | Works out an address and stores the address itself, without reading memory. | ${NONE}
push | Push onto the stack | Subtracts 4 from ESP, then stores the value there. | ${NONE}
pop | Pop off the stack | Takes the value at the top of the stack, then adds 4 to ESP. | ${NONE}
pushad | Push all registers | Pushes EAX, ECX, EDX, EBX, ESP, EBP, ESI and EDI. | ${NONE}
popad | Pop all registers | Restores the registers saved by PUSHAD, except ESP. | ${NONE}
pusha | Push all 16-bit registers | Pushes AX, CX, DX, BX, SP, BP, SI and DI. | ${NONE}
popa | Pop all 16-bit registers | Restores the registers saved by PUSHA, except SP. | ${NONE}
pushfd pushf | Push the flags | Saves the flags register on the stack. | ${NONE}
popfd popf | Pop the flags | Restores the flags register from the stack. | Flags: all replaced
call | Call a procedure | Pushes the address of the next instruction (the return address), then jumps to the procedure. | ${NONE}
ret retn | Return from a procedure | Pops the return address into EIP. "ret 8" also removes 8 bytes of parameters. | ${NONE}
retf | Far return | Pops both a return address and a code segment. Not used in normal 32-bit programs. | ${NONE}
jmp | Jump | Always continues at the target. | ${NONE}
loop | Loop | Subtracts 1 from ECX and jumps to the label if ECX isn't 0. If ECX starts at 0 it repeats about 4 billion times. | ${NONE}
loope loopz | Loop while equal | Subtracts 1 from ECX and jumps if ECX isn't 0 and ZF is 1. | ${NONE}
loopne loopnz | Loop while not equal | Subtracts 1 from ECX and jumps if ECX isn't 0 and ZF is 0. | ${NONE}
jecxz jcxz | Jump if the counter is zero | Jumps if ECX (or CX) is 0. Often placed before a LOOP. | ${NONE}
enter | Create a stack frame | Saves EBP, points it at the frame and makes room for local variables. | ${NONE}
leave | Remove the stack frame | Copies EBP to ESP and pops the old EBP. The opposite of ENTER. | ${NONE}
xchg | Exchange | Swaps the two operands. | ${NONE}
movzx | Move with zero-extend | Copies a smaller value into a bigger register and fills the rest with 0. Use it for unsigned values. | ${NONE}
movsx | Move with sign-extend | Copies a smaller value into a bigger register and fills the rest with its sign bit. Use it for signed values. | ${NONE}
shl sal | Shift left | Moves the bits left and fills with 0. Each step doubles the number. | Flags: CF gets the last bit shifted out
shr | Shift right | Moves the bits right and fills with 0. Each step halves an unsigned number. | Flags: CF gets the last bit shifted out
sar | Shift arithmetic right | Moves the bits right but keeps the sign bit. Halves a signed number, rounding down. | Flags: CF gets the last bit shifted out
rol | Rotate left | Moves the bits left, and bits that fall off come back on the right. | Flags: CF gets the last bit rotated
ror | Rotate right | Moves the bits right, and bits that fall off come back on the left. | Flags: CF gets the last bit rotated
rcl | Rotate left through carry | Rotates left with the carry flag acting as an extra bit. | Flags: CF is part of the rotation
rcr | Rotate right through carry | Rotates right with the carry flag acting as an extra bit. | Flags: CF is part of the rotation
shld | Shift left double | Shifts the first operand left and fills it with bits from the second. | Flags: CF gets the last bit shifted out
shrd | Shift right double | Shifts the first operand right and fills it with bits from the second. | Flags: CF gets the last bit shifted out
bt | Bit test | Copies the chosen bit into the carry flag. | Flags: CF gets the bit
bts | Bit test and set | Copies the chosen bit into the carry flag, then sets it to 1. | Flags: CF gets the old bit
btr | Bit test and reset | Copies the chosen bit into the carry flag, then clears it to 0. | Flags: CF gets the old bit
btc | Bit test and complement | Copies the chosen bit into the carry flag, then flips it. | Flags: CF gets the old bit
bsf | Bit scan forward | Finds the position of the lowest 1 bit. | Flags: ZF is set if the source was 0
bsr | Bit scan reverse | Finds the position of the highest 1 bit. | Flags: ZF is set if the source was 0
bswap | Byte swap | Reverses the order of the 4 bytes in a register. | ${NONE}
popcnt | Count bits | Counts how many bits are 1. | Flags: ZF is set if the source was 0
xadd | Exchange and add | Swaps the operands, then puts their sum in the first. | ${ALL}
cmpxchg | Compare and exchange | Compares the accumulator with the first operand. If equal, stores the second operand there. | Flags: ZF is set if they were equal
movsb movsw movsd movs | Move string data | Copies a byte, word or doubleword from the address in ESI to the address in EDI, then moves both along. | ${NONE}
cmpsb cmpsw cmpsd cmps | Compare string data | Compares the value at ESI with the value at EDI, then moves both along. | ${ALL}
scasb scasw scasd scas | Scan string | Compares AL, AX or EAX with the value at EDI, then moves EDI along. | ${ALL}
stosb stosw stosd stos | Store string data | Stores AL, AX or EAX at the address in EDI, then moves EDI along. | ${NONE}
lodsb lodsw lodsd lods | Load string data | Loads the value at ESI into AL, AX or EAX, then moves ESI along. | ${NONE}
insb insw insd outsb outsw outsd in out | Port input and output | Talks to hardware ports. Windows doesn't let normal programs use it. | ${NONE}
rep | Repeat | Repeats the string instruction after it ECX times. | Uses ECX as the counter
repe repz | Repeat while equal | Repeats the string instruction while ECX isn't 0 and ZF is 1. | Uses ECX as the counter
repne repnz | Repeat while not equal | Repeats the string instruction while ECX isn't 0 and ZF is 0. | Uses ECX as the counter
xlat xlatb | Table lookup | Replaces AL with the byte at EBX + AL. | ${NONE}
cld | Clear direction flag | Makes string instructions move forward through memory. | Flags: DF becomes 0
std | Set direction flag | Makes string instructions move backward through memory. | Flags: DF becomes 1
clc | Clear carry | Sets the carry flag to 0. | Flags: CF becomes 0
stc | Set carry | Sets the carry flag to 1. | Flags: CF becomes 1
cmc | Complement carry | Flips the carry flag. | Flags: CF is flipped
cli sti | Interrupt flag | Turns hardware interrupts off or on. Only the operating system may do this. | Not allowed in normal programs
lahf | Load flags into AH | Copies SF, ZF, AF, PF and CF into AH. | ${NONE}
sahf | Store AH into flags | Copies AH into SF, ZF, AF, PF and CF. | Flags: replaced from AH
nop | No operation | Does nothing. | ${NONE}
pause | Pause | Hints that the program is waiting in a tight loop. | ${NONE}
hlt | Halt | Stops the processor. Only the operating system may do this. | Not allowed in normal programs
int | Software interrupt | Calls the operating system by number. "int 3" is a breakpoint. INT 21h is 16-bit DOS and doesn't work here. | Depends on the interrupt
into | Interrupt on overflow | Raises an error if the overflow flag is set. | ${NONE}
ud2 | Undefined instruction | Crashes on purpose. | ${NONE}
cpuid | Processor information | Returns details about the processor in EAX, EBX, ECX and EDX. | ${NONE}
rdtsc | Read time-stamp counter | Puts a running count of processor cycles in EDX:EAX. | ${NONE}
daa | Decimal adjust after addition | Corrects AL after adding two packed decimal (BCD) values. | Flags: CF and AF show a decimal carry
das | Decimal adjust after subtraction | Corrects AL after subtracting two packed decimal (BCD) values. | Flags: CF and AF show a decimal borrow
aaa | ASCII adjust after addition | Corrects AL after adding two decimal digits, carrying into AH. | Flags: CF and AF show a decimal carry
aas | ASCII adjust after subtraction | Corrects AL after subtracting two decimal digits, borrowing from AH. | Flags: CF and AF show a decimal borrow
aam | ASCII adjust after multiply | Splits AL into two decimal digits: tens in AH and units in AL. | Flags: ZF, SF and PF follow AL
aad | ASCII adjust before division | Joins the digits in AH and AL into one number in AL. | Flags: ZF, SF and PF follow AL
fld | Load floating-point value | Pushes a number onto the FPU stack, so it becomes ST(0). | FPU
fild | Load integer | Converts an integer to floating point and pushes it onto the FPU stack. | FPU
fst | Store floating-point value | Copies ST(0) to memory or another FPU register. | FPU
fstp | Store and pop | Copies ST(0) out, then removes it from the FPU stack. | FPU
fist | Store as integer | Rounds ST(0) to an integer and stores it. | FPU
fistp fisttp | Store as integer and pop | Stores ST(0) as an integer, then removes it from the FPU stack. FISTTP cuts off the fraction instead of rounding. | FPU
fbld fbstp | Packed decimal load and store | Loads or stores a packed decimal (BCD) number. | FPU
fadd fiadd faddp | Floating-point add | Adds numbers on the FPU stack. A P at the end also pops the stack, and an I means the operand is an integer. | FPU
fsub fisub fsubp fsubr fisubr fsubrp | Floating-point subtract | Subtracts on the FPU stack. An R means the operands are reversed, and a P at the end also pops. | FPU
fmul fimul fmulp | Floating-point multiply | Multiplies on the FPU stack. A P at the end also pops the stack. | FPU
fdiv fidiv fdivp fdivr fidivr fdivrp | Floating-point divide | Divides on the FPU stack. An R means the operands are reversed, and a P at the end also pops. | FPU
fcom fcomp fcompp ficom ficomp fucom fucomp fucompp ftst | Floating-point compare | Compares ST(0) and puts the answer in the FPU status word. Use FNSTSW AX and SAHF to move it into the flags. | FPU
fcomi fcomip fucomi fucomip | Compare and set flags | Compares ST(0) with another FPU register and sets ZF, PF and CF directly. Follow it with JA, JB or JE. | FPU
fchs | Change sign | Makes ST(0) negative or positive. | FPU
fabs | Absolute value | Removes the sign of ST(0). | FPU
fsqrt | Square root | Replaces ST(0) with its square root. | FPU
fsin fcos fsincos fptan fpatan | Trigonometry | Works on ST(0) in radians. | FPU
fldpi | Load pi | Pushes pi onto the FPU stack. | FPU
fld1 | Load 1.0 | Pushes 1.0 onto the FPU stack. | FPU
fldz | Load 0.0 | Pushes 0.0 onto the FPU stack. | FPU
fldl2t fldl2e fldlg2 fldln2 | Load a logarithm constant | Pushes a fixed logarithm value onto the FPU stack. | FPU
fxch | Exchange | Swaps ST(0) with another FPU register. | FPU
finit fninit | Initialise the FPU | Empties the FPU stack and restores the default settings. | FPU
frndint | Round to integer | Rounds ST(0) using the current rounding mode. | FPU
fstcw fnstcw | Store control word | Saves the FPU settings, such as the rounding mode. | FPU
fldcw | Load control word | Changes the FPU settings, such as the rounding mode. | FPU
fstsw fnstsw | Store status word | Copies the FPU status, including compare results, to AX or memory. | FPU
fwait wait | Wait for the FPU | Waits for the FPU and checks for floating-point errors. | FPU
fyl2x fyl2xp1 f2xm1 fscale fprem fprem1 fxtract | Advanced FPU maths | Building blocks for logarithms, powers and remainders. | FPU
fnop ffree fincstp fdecstp fclex fnclex fxam fldenv fnstenv frstor fnsave | FPU housekeeping | Manages the FPU's own state. | FPU
`);

const CONDITIONS = table(`
e z | equal, or zero | ZF = 1
ne nz | not equal, or not zero | ZF = 0
a nbe | above (unsigned) | CF = 0 and ZF = 0
ae nb nc | above or equal (unsigned), or no carry | CF = 0
b nae c | below (unsigned), or carry | CF = 1
be na | below or equal (unsigned) | CF = 1 or ZF = 1
g nle | greater (signed) | ZF = 0 and SF = OF
ge nl | greater or equal (signed) | SF = OF
l nge | less (signed) | SF is different from OF
le ng | less or equal (signed) | ZF = 1, or SF is different from OF
s | negative | SF = 1
ns | not negative | SF = 0
o | signed overflow | OF = 1
no | no signed overflow | OF = 0
p pe | even parity | PF = 1
np po | odd parity | PF = 0
`);

const DIRECTIVES = table(`
include | Include a file | Copies another file into this one before assembling. Irvine32.inc declares the Irvine procedures.
includelib | Link with a library | Names a library to use when linking.
.data | Data segment | Variables with starting values go below this line.
.data? | Uninitialised data segment | Variables without starting values go here. They start as 0.
.const | Constant data segment | Read-only data goes below this line.
.code | Code segment | Instructions go below this line.
.stack | Stack size | Reserves space for the stack.
.model | Memory model | Says how the program is organised. "flat, stdcall" is standard for 32-bit Windows.
.386 .486 .586 .686 .386p .486p .586p .686p | Processor type | Allows instructions up to this processor.
.if .elseif .else .endif | High-level IF | The assembler turns this into CMP and jumps. Step into the disassembly to see what it wrote.
.while .endw .repeat .until .untilcxz .break .continue | High-level loop | The assembler turns this into a compare and jumps.
proc | Start of a procedure | Names a block of code you can CALL. It can list parameters and registers to save.
endp | End of a procedure | Closes the PROC with the same name.
end | End of the program | The last line of the file. The name after it is where the program starts.
proto | Procedure prototype | Declares a procedure's name and parameters so INVOKE can check them.
invoke | Call with arguments | Pushes the arguments and calls the procedure in one line. The assembler writes the PUSH and CALL for you.
struct ends union | Structure | Groups several fields under one name.
macro endm exitm | Macro | A named piece of code the assembler pastes in wherever you use its name.
local | Local variable | In a procedure, makes a variable on the stack, found through EBP. In a macro, makes a unique label.
uses | Save registers | Pushes these registers at the start of the procedure and pops them before it returns.
extern externdef extrn public | Shared names | Lets several files use the same procedure or variable.
equ textequ | Named constant | Gives a name to a value or text. It takes no memory.
label | Second name | Gives another name and size to the next address without using memory.
align | Align | Skips bytes so that the next item starts at a multiple of this number.
byte db | 8-bit value (unsigned) | 1 byte, from 0 to 255. Text is stored as BYTEs, one per character.
sbyte | 8-bit value (signed) | 1 byte, from -128 to 127.
word dw | 16-bit value (unsigned) | 2 bytes, from 0 to 65,535.
sword | 16-bit value (signed) | 2 bytes, from -32,768 to 32,767.
dword dd | 32-bit value (unsigned) | 4 bytes, from 0 to 4,294,967,295. The same size as EAX.
sdword | 32-bit value (signed) | 4 bytes, from -2,147,483,648 to 2,147,483,647.
fword | 48-bit value | 6 bytes, usually a far pointer.
qword sqword dq | 64-bit value | 8 bytes.
tbyte dt | 80-bit value | 10 bytes, for packed decimal or extended floating point.
real4 | Single-precision number | A 4-byte floating-point number with about 7 significant digits.
real8 | Double-precision number | An 8-byte floating-point number with about 15 significant digits.
real10 | Extended-precision number | A 10-byte floating-point number.
dup | Duplicate | Repeats a value. "10 DUP(0)" makes ten zeros.
ptr | Pointer or size | Says how many bytes to use, such as "BYTE PTR [esi]", when the assembler can't tell.
offset | Address of a variable | Gives the address of a variable, not its contents.
addr | Address of an argument | Passes an address to a procedure. Only works inside INVOKE.
type | Size of one element | The number of bytes in one element of a variable: 4 for a DWORD.
lengthof | Number of elements | How many elements an array has.
sizeof | Total bytes | LENGTHOF multiplied by TYPE.
size length | Older size operators | Work like SIZEOF and LENGTHOF, but only look at the first value on the line.
title comment option assume org | Assembler setting | An instruction to the assembler. It makes no machine code.
segment near far flat stdcall c short typedef record this | Assembler keyword | Tells the assembler about memory layout, calling rules or types.
vararg req for forc while repeat rept | Macro keyword | Used for macro parameters and repeated blocks.
if else elseif endif ifdef ifndef ifb ifnb ifidn ifidni ifdif purge | Conditional assembly | Decided while assembling, not while the program runs.
and or not xor eq ne lt gt le ge mod shl shr | Assembly-time operator | Here the assembler works this out itself, before the program runs.
high low highword lowword | Part of a constant | Takes the upper or lower half of a value while assembling.
`);

const LIBRARY = table(`
writestring | Print text | Prints characters until it finds a 0 byte. | In: EDX = address of the text
writeint | Print a signed number | Prints a number with its + or - sign. | In: EAX = the number
writedec | Print an unsigned number | Prints a number without a sign. | In: EAX = the number
writehex | Print in hexadecimal | Prints 8 hex digits. | In: EAX = the number
writehexb | Print in hexadecimal, choosing the size | Prints 2, 4 or 8 hex digits. | In: EAX = the number, EBX = size in bytes (1, 2 or 4)
writebin | Print in binary | Prints 32 bits in groups of four. | In: EAX = the number
writebinb | Print in binary, choosing the size | Prints 8, 16 or 32 bits. | In: EAX = the number, EBX = size in bytes (1, 2 or 4)
writechar | Print one character | Prints a single character. | In: AL = the character
writefloat | Print a floating-point number | Prints ST(0) in scientific notation. | In: ST(0)
crlf | New line | Moves the cursor to the start of the next line. | No inputs
clrscr | Clear the screen | Clears the console and moves the cursor to the top left. | No inputs
readint | Read a signed number | Waits for a number and Enter. | Out: EAX = the number. OF = 1 if it wasn't valid
readdec | Read an unsigned number | Waits for a number and Enter. | Out: EAX = the number. CF = 1 if it wasn't valid
readhex | Read a hexadecimal number | Waits for hex digits and Enter. | Out: EAX = the number
readfloat | Read a floating-point number | Waits for a number and Enter, then pushes it on the FPU stack. | Out: ST(0)
readstring | Read a line of text | Waits for text and Enter, then adds a 0 byte at the end. | In: EDX = buffer address, ECX = most characters to read. Out: EAX = characters typed
readchar | Read one key | Waits for a key without showing it. | Out: AL = the character, AH = the scan code
readkey | Check for a key | Looks for a key without waiting. | Out: ZF = 1 if no key. Otherwise AL = character, AH = scan code, DX = virtual key, EBX = control keys
readkeyflush | Clear waiting keys | Throws away keys typed but not read yet. | No inputs
gotoxy | Move the cursor | Moves the cursor to a row and column, counting from 0. | In: DH = row, DL = column
getmaxxy | Console size | Gets the size of the console. | Out: AX = rows, DX = columns
settextcolor | Change text colour | Sets the colours for text printed after this. | In: EAX = text colour + background colour * 16
gettextcolor | Get text colour | Gets the current colours. | Out: AL = colours. The upper half is the background
delay | Wait | Pauses the program. | In: EAX = milliseconds
waitmsg | Wait for a key | Shows "Press any key to continue..." and waits. | No inputs
dumpregs | Show registers | Prints the registers and flags. | No inputs
dumpmem | Show memory | Prints a block of memory in hexadecimal. | In: ESI = address, ECX = number of units, EBX = unit size (1, 2 or 4)
random32 | Random number | Makes a random 32-bit number. | Out: EAX = the number
randomrange | Random number in a range | Makes a random number from 0 up to one less than EAX. | In: EAX = the limit. Out: EAX = the number
randomize | Seed the random numbers | Uses the clock so each run is different. Call it once at the start. | No inputs
getmseconds | Time of day | Milliseconds since midnight. Handy for timing code. | Out: EAX = milliseconds
getdatetime | Date and time | Stores the date and time as a 64-bit Windows FILETIME. | In: the address of a QWORD, as an argument
strlength | Length of text | Counts the characters before the 0 byte. | In: EDX = address. Out: EAX = length
str_length | Length of text | Counts the characters before the 0 byte. | In: address, as an argument. Out: EAX = length
str_compare | Compare text | Compares two strings and sets the flags like CMP. | In: two addresses. Out: use JE, JB or JA
str_copy | Copy text | Copies a string including its 0 byte. | In: source address, then target address
str_trim | Trim text | Removes a chosen character from the end. | In: address and character
str_ucase | Uppercase text | Changes a string to capital letters. | In: address
isdigit | Is it a digit? | Checks whether a character is 0 to 9. | In: AL. Out: ZF = 1 if it is a digit
parseinteger32 | Text to signed number | Converts digits in memory to a number. | In: EDX = address, ECX = length. Out: EAX = the number, OF = 1 if it wasn't valid
parsedecimal32 | Text to unsigned number | Converts digits in memory to a number. | In: EDX = address, ECX = length. Out: EAX = the number, CF = 1 if it wasn't valid
msgbox | Message box | Shows a pop-up message. | In: EDX = text, EBX = title (or 0)
msgboxask | Yes or no question | Shows a pop-up with Yes and No. | In: EDX = question, EBX = title (or 0). Out: EAX = 6 for Yes, 7 for No
openinputfile | Open a file to read | Opens a file that already exists. | In: EDX = address of the file name. Out: EAX = handle, or -1 if it failed
createoutputfile | Create a file | Makes a new file, replacing any old one. | In: EDX = address of the file name. Out: EAX = handle, or -1 if it failed
readfromfile | Read from a file | Reads bytes into memory. | In: EAX = handle, EDX = buffer, ECX = most bytes to read. Out: EAX = bytes read, CF = 1 if it failed
writetofile | Write to a file | Writes bytes from memory. | In: EAX = handle, EDX = buffer, ECX = bytes to write. Out: EAX = bytes written
closefile | Close a file | Finishes with a file. | In: EAX = handle
getcommandtail | Command line | Copies the text typed after the program's name. | In: EDX = buffer. Out: CF = 1 if there was none
showfpustack | Show the FPU stack | Prints the floating-point registers. | No inputs
writestackframe writestackframename | Show the stack frame | Prints the current procedure's parameters, saved registers and locals. | In: how many of each, as arguments
writewindowsmsg | Show the last Windows error | Prints the message for the most recent Windows error. | No inputs
exitprocess | End the program | Stops the program and gives Windows an exit code. | In: exit code, as an argument
exit | End the program | A shortcut in Irvine32.inc for INVOKE ExitProcess, 0. | No inputs
mwrite mwriteln | Print text (macro) | Prints text written directly in quotes. MWriteLn also starts a new line. | Needs INCLUDE Macros.inc
mwritestring | Print a string variable (macro) | Prints a variable without loading EDX yourself. | Needs INCLUDE Macros.inc
mwritespace | Print spaces (macro) | Prints one or more spaces. | Needs INCLUDE Macros.inc
mreadstring | Read into a variable (macro) | Reads a line of text into a variable. | Needs INCLUDE Macros.inc
mgotoxy | Move the cursor (macro) | Takes the column first, then the row. | Needs INCLUDE Macros.inc
mdump mdumpmem mshow mshowregister | Show values (macro) | Prints a variable, a block of memory or a register. | Needs INCLUDE Macros.inc
`);

const PANELS = {
  Disassembly: 'The machine code your program became. Each grey line is your source, and below it are the instructions the processor really runs, with their address and bytes.',
  Registers: 'Small, very fast storage inside the processor. Each one holds 32 bits. Yellow means it just changed.',
  Variables: 'What your .data section holds right now, read from memory using the type you gave each variable.',
  Stack: 'Memory for return addresses, parameters, saved registers and locals. ESP points at the top. It grows downward, so each PUSH moves to a lower address.',
  Memory: 'Raw bytes in hexadecimal, 8 per row, with the same bytes as text on the right. Numbers are stored lowest byte first (little-endian).',
  Console: 'What your program prints. Click here to type input.',
  'FPU stack': 'The floating-point registers. ST(0) is the top, and it is the one most FPU instructions use.',
};

const card = (title, name, body, ...rows) => ({ title, name, body, rows: rows.filter(Boolean) });
const hex = (v, n = 8) => (v >>> 0).toString(16).toUpperCase().padStart(n, '0') + 'h';
const signed = (v, bits) => bits === 32 ? v | 0 : v << (32 - bits) >> (32 - bits);
const character = b => b >= 32 && b < 127 ? `'${String.fromCharCode(b)}'` : null;

export const instructionNames = () => [...INSTRUCTIONS.keys(), ...['j', 'set', 'cmov'].flatMap(kind => [...CONDITIONS.keys()].map(c => kind + c))];

export function parseNumber(text) {
  const t = text.toLowerCase();
  const pick = (re, base) => re.test(t) ? parseInt(t, base) : null;
  return pick(/^\d[\da-f]*h$/, 16) ?? pick(/^[01]+[by]$/, 2) ?? pick(/^[0-7]+[oq]$/, 8) ?? pick(/^\d+[dt]?$/, 10);
}

function registerParts(key, parent, whole) {
  if (!/^(E[ABCD]X|E[SD]I|E[SB]P)$/.test(parent)) return null;
  const half = parent.slice(1), letter = half[0];
  const parts = [[parent, 32, 0], [half, 16, 0]];
  if (half.endsWith('X')) parts.push([letter + 'H', 8, 8], [letter + 'L', 8, 0]);
  return parts.map(([name, bits, from]) => ({
    name, bits, from, on: name.toLowerCase() === key,
    value: whole === undefined ? null : hex(bits === 32 ? whole : whole >>> from & (2 ** bits - 1), bits / 4),
  }));
}

export function explainRegister(name, regs, pointsTo) {
  const key = name.toLowerCase(), known = REGISTERS.get(key);
  if (!known) return null;
  const parent = /^[abcd][xlh]$/.test(key) ? `E${key[0].toUpperCase()}X` : /^([sd]i|[sb]p)$/.test(key) ? 'E' + key.toUpperCase() : key.toUpperCase();
  const whole = regs?.find(r => r[0] === parent)?.[1];
  const rows = [];
  if (whole !== undefined && key !== 'efl') {
    const bits = key.length === 3 ? 32 : /[lh]$/.test(key) ? 8 : 16;
    const value = bits === 32 ? whole : bits === 16 ? whole & 0xffff : key[1] === 'h' ? whole >> 8 & 255 : whole & 255;
    if (key === 'eip') rows.push(['Hex', hex(value)]);
    rows.push(['Unsigned', String(value >>> 0)]);
    if (signed(value, bits) < 0) rows.push(['Signed', String(signed(value, bits))]);
    if (bits === 8 && character(value)) rows.push(['Character', character(value)]);
    const place = bits === 32 && pointsTo?.(value);
    if (place) rows.push(['Points to', place]);
  }
  const size = key === 'st' ? '80-bit' : /^[cdsefg]s$/.test(key) ? '16-bit' : key.length === 3 ? '32-bit' : /[lh]$/.test(key) ? '8-bit' : '16-bit';
  return { ...card(key === 'efl' ? 'EFLAGS' : key.toUpperCase(), ...known.slice(0, 2), ...rows), size, parts: registerParts(key, parent, whole) };
}

export function explainFlag(name, value) {
  const [full, body, note] = FLAGS.get(name.toLowerCase()) ?? [];
  return full ? card(name.toUpperCase(), full, body, value === undefined ? null : ['Now', value ? '1 (set)' : '0 (clear)'], ['Used by', note]) : null;
}

export function explainInstruction(name) {
  const key = name.toLowerCase(), known = INSTRUCTIONS.get(key);
  if (known) return card(key.toUpperCase(), known[0], known[1], known[2] === 'FPU' ? null : ['', known[2]]);
  const [, kind, cc] = /^(j|set|cmov|fcmov)(\w+)$/.exec(key) ?? [];
  const condition = CONDITIONS.get(cc);
  if (!condition) return null;
  const [words, test] = condition;
  if (kind === 'j') return card(key.toUpperCase(), `Jump if ${words}`, 'Goes to the label if the condition is true. Otherwise the next line runs. Usually comes right after CMP or TEST.', ['Jumps when', test]);
  if (kind === 'set') return card(key.toUpperCase(), `Set byte if ${words}`, 'Stores 1 in the byte if the condition is true, and 0 if not.', ['True when', test]);
  return card(key.toUpperCase(), `Move if ${words}`, 'Copies the value only if the condition is true.', ['Moves when', test]);
}

const entry = (map, key, title) => { const k = map.get(key); return k ? card(title, k[0], k[1], k[2] && ['', k[2]]) : null; };
export const explainDirective = name => entry(DIRECTIVES, name.toLowerCase(), name.toUpperCase());
export const explainLibrary = name => entry(LIBRARY, name.toLowerCase(), name);
export const explainPanel = name => PANELS[name] ? card(name, '', PANELS[name]) : null;

export function explainNumber(text) {
  const v = parseNumber(text);
  if (v === null || v > 0xffffffff) return null;
  return card(text, 'Number', '', ['Decimal', String(v)], ['Hex', hex(v, v > 0xffff ? 8 : v > 255 ? 4 : 2)], v < 65536 && ['Binary', v.toString(2) + 'b'], v < 256 && character(v) && ['Character', character(v)]);
}

export function explainByte(address, bytes, i) {
  const b = bytes[i], rows = [['Decimal', String(b)], ['Binary', b.toString(2).padStart(8, '0') + 'b']];
  if (character(b)) rows.push(['Character', character(b)]);
  const four = bytes.slice(i, i + 4);
  if (four.length === 4 && !four.includes(null)) {
    const v = (four[0] | four[1] << 8 | four[2] << 16 | four[3] << 24) >>> 0;
    rows.push(['As a DWORD', `${v}${v > 0x7fffffff ? ` (signed ${v | 0})` : ''}`]);
  }
  return card(hex(b, 2), `Byte at ${hex(address + i)}`, 'A DWORD starting here is this byte and the next three, lowest byte first.', ...rows);
}

export function explainSlot(slot, snapshot) {
  const { address, value, note } = slot, ebp = snapshot.regs.find(r => r[0] === 'EBP')[1];
  const rows = [['Unsigned', String(value)], ...(value > 0x7fffffff ? [['Signed', String(value | 0)]] : [])];
  const top = slot.marks.includes('ESP') ? 'ESP points here, so this is the value POP would take. ' : '';
  const local = snapshot.locals.find(v => address >= v.address && address < v.address + 4);
  if (snapshot.locals.length) {
    const from = address - ebp;
    rows.push(['Found at', from ? `[ebp${from > 0 ? '+' : '-'}${Math.abs(from)}]` : '[ebp]']);
    if (from === 0) return card(hex(value), 'Saved EBP', top + "The caller's frame pointer, saved so it can be put back when this procedure returns.", ...rows);
    if (from === 4) return card(hex(value), 'Return address', top + 'CALL put this here. RET takes it off and continues from there.', ...rows);
    if (local) return card(hex(value), `${from > 0 ? 'Parameter' : 'Local variable'} ${local.name}`, top + (from > 0 ? 'Pushed by the caller before the CALL.' : 'Space made for this procedure when it started.'), ...rows);
  }
  if (note === 'back to Windows') return card(hex(value), 'Return address', top + 'Windows called main, so a RET from main goes back to Windows and ends the program.', ...rows);
  if (note && /^[a-z_@$?]/i.test(note)) rows.push(['Points to', note]);
  return card(hex(value), `Stack slot at ${hex(address)}`, top + 'Each slot is 4 bytes.', ...rows);
}

export function explainWord(word, { first = false, snapshot = null, pointsTo } = {}) {
  const key = word.toLowerCase();
  const variable = snapshot && [...snapshot.locals, ...snapshot.variables].find(v => v.name.toLowerCase() === key);
  if (variable) return card(variable.name, variable.type, '', ['Value now', variable.value], ['Address', hex(variable.address)]);
  if (first && INSTRUCTIONS.has(key)) return explainInstruction(key);
  return explainRegister(key, snapshot?.regs, pointsTo) ?? explainLibrary(word) ?? explainDirective(key) ?? explainInstruction(key) ?? (/^\d/.test(key) ? explainNumber(word) : null);
}
