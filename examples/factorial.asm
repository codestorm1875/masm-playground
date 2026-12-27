; A recursive procedure with a stack parameter.
INCLUDE Irvine32.inc

Factorial PROTO, n:DWORD

.data
equals BYTE "! = ", 0

.code
main PROC
    mov  ecx, 1
again:
    mov  eax, ecx
    call WriteDec
    mov  edx, OFFSET equals
    call WriteString
    INVOKE Factorial, ecx
    call WriteDec
    call Crlf
    inc  ecx
    cmp  ecx, 12
    jbe  again
    exit
main ENDP

Factorial PROC USES ebx, n:DWORD
    mov  eax, 1
    .IF n > 1
        mov  ebx, n
        dec  ebx
        INVOKE Factorial, ebx
        mul  n
    .ENDIF
    ret
Factorial ENDP
END main
