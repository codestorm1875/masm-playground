; Prints a greeting.
INCLUDE Irvine32.inc

.data
message BYTE "Hello, assembly!", 0

.code
main PROC
    mov  edx, OFFSET message    ; WriteString prints the text EDX points to
    call WriteString
    call Crlf
    exit
main ENDP
END main
