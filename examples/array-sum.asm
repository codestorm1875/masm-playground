; Adds up an array with LOOP. Press Debug, then Next line and watch ECX and EAX.
INCLUDE Irvine32.inc

.data
scores DWORD 72, 65, 88, 91, 54
total  BYTE "Total: ", 0
mean   BYTE "Average: ", 0

.code
main PROC
    mov  esi, OFFSET scores
    mov  ecx, LENGTHOF scores
    mov  eax, 0
next:
    add  eax, [esi]
    add  esi, TYPE scores
    loop next

    mov  edx, OFFSET total
    call WriteString
    call WriteDec
    call Crlf

    mov  edx, 0                 ; DIV divides EDX:EAX, so clear EDX first
    mov  ebx, LENGTHOF scores
    div  ebx
    mov  edx, OFFSET mean
    call WriteString
    call WriteDec
    call Crlf
    exit
main ENDP
END main
