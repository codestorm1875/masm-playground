; Asks for two numbers and prints their sum.
INCLUDE Irvine32.inc

.data
ask1   BYTE "First number: ", 0
ask2   BYTE "Second number: ", 0
answer BYTE "The sum is ", 0
first  SDWORD ?

.code
main PROC
    mov  edx, OFFSET ask1
    call WriteString
    call ReadInt                ; the number arrives in EAX
    mov  first, eax

    mov  edx, OFFSET ask2
    call WriteString
    call ReadInt
    add  eax, first

    mov  edx, OFFSET answer
    call WriteString
    call WriteInt
    call Crlf
    exit
main ENDP
END main
