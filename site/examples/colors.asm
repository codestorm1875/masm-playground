; Shows all 16 text colours, then moves a star with the arrow keys.
INCLUDE Irvine32.inc
INCLUDE Macros.inc

.data
col BYTE 40
row BYTE 14

.code
main PROC
    mov  ecx, 0
swatch:
    mov  eax, ecx
    .IF eax == 0
        mov eax, black + (lightGray * 16)
    .ENDIF
    call SetTextColor
    mWrite " Colour "
    mov  eax, ecx
    call WriteDec
    call Crlf
    inc  ecx
    cmp  ecx, 16
    jb   swatch

    mov  eax, white
    call SetTextColor
    mWrite "Arrow keys move the star. Esc quits."
draw:
    mGotoxy col, row
    mWrite "*"
wait1:
    mov  eax, 20
    call Delay
    call ReadKey
    jz   wait1
    .IF dx == VK_LEFT && col > 20
        dec col
    .ELSEIF dx == VK_RIGHT && col < 78
        inc col
    .ELSEIF dx == VK_UP && row > 0
        dec row
    .ELSEIF dx == VK_DOWN && row < 15
        inc row
    .ELSEIF dx == VK_ESCAPE
        mGotoxy 0, 18
        exit
    .ENDIF
    jmp  draw
main ENDP
END main
