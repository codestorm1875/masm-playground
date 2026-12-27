; Reverses whatever you type by pushing it on the stack.
INCLUDE Irvine32.inc

.data
prompt BYTE "Type something: ", 0
text   BYTE 81 DUP(0)

.code
main PROC
    mov  edx, OFFSET prompt
    call WriteString
    mov  edx, OFFSET text
    mov  ecx, SIZEOF text
    call ReadString             ; EAX = number of characters
    cmp  eax, 0
    je   done

    mov  ecx, eax
    mov  esi, 0
fill:
    movzx eax, text[esi]
    push eax
    inc  esi
    loop fill

    mov  ecx, esi
    mov  esi, 0
drain:
    pop  eax
    mov  text[esi], al
    inc  esi
    loop drain

    call WriteString
    call Crlf
done:
    exit
main ENDP
END main
