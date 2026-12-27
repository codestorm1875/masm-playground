; Independent interface file for MASM Playground.
; Declares the names used by Irvine32 and Win32 console programs.

IFNDEF IRVINE32_INCLUDED
IRVINE32_INCLUDED = 1

INCLUDE SmallWin.inc
INCLUDE VirtualKeys.inc

CloseFile PROTO
Clrscr PROTO
CreateOutputFile PROTO
Crlf PROTO
Delay PROTO
DumpMem PROTO
DumpRegs PROTO
GetCommandTail PROTO
GetDateTime PROTO, startTime:PTR QWORD
GetMaxXY PROTO
GetMseconds PROTO
GetTextColor PROTO
Gotoxy PROTO
IsDigit PROTO
MsgBox PROTO
MsgBoxAsk PROTO
OpenInputFile PROTO
ParseDecimal32 PROTO
ParseInteger32 PROTO
Random32 PROTO
RandomRange PROTO
Randomize PROTO
ReadChar PROTO
ReadDec PROTO
ReadFloat PROTO
ReadFromFile PROTO
ReadHex PROTO
ReadInt PROTO
ReadKey PROTO
ReadKeyFlush PROTO
ReadString PROTO
SetTextColor PROTO
ShowFPUStack PROTO
StrLength PROTO
Str_compare PROTO, string1:PTR BYTE, string2:PTR BYTE
Str_copy PROTO, source:PTR BYTE, target:PTR BYTE
Str_length PROTO, pString:PTR BYTE
Str_trim PROTO, pString:PTR BYTE, char:BYTE
Str_ucase PROTO, pString:PTR BYTE
WaitMsg PROTO
WriteBin PROTO
WriteBinB PROTO
WriteChar PROTO
WriteDec PROTO
WriteFloat PROTO
WriteHex PROTO
WriteHexB PROTO
WriteInt PROTO
WriteStackFrame PROTO, numParam:DWORD, numLocalVal:DWORD, numSavedReg:DWORD
WriteStackFrameName PROTO, numParam:DWORD, numLocalVal:DWORD, numSavedReg:DWORD, procName:PTR BYTE
WriteString PROTO
WriteToFile PROTO
WriteWindowsMsg PROTO

black                           = 0
blue                            = 1
green                           = 2
cyan                            = 3
red                             = 4
magenta                         = 5
brown                           = 6
lightGray                       = 7
gray                            = 8
lightBlue                       = 9
lightGreen                      = 10
lightCyan                       = 11
lightRed                        = 12
lightMagenta                    = 13
yellow                          = 14
white                           = 15

FPU_ENVIRON STRUCT
    controlWord WORD ?
    ALIGN DWORD
    statusWord WORD ?
    ALIGN DWORD
    tagWord WORD ?
    ALIGN DWORD
    instrPointerOffset DWORD ?
    instrPointerSelector DWORD ?
    operandPointerOffset DWORD ?
    operandPointerSelector WORD ?
    WORD ?
FPU_ENVIRON ENDS

ENDIF
