; Guess the number between 1 and 100.
INCLUDE Irvine32.inc
INCLUDE Macros.inc

.data
secret DWORD ?
tries  DWORD 0

.code
main PROC
    call Randomize
    mov  eax, 100
    call RandomRange            ; 0 to 99
    inc  eax
    mov  secret, eax
    mWriteLn "I'm thinking of a number from 1 to 100."

ask:
    mWrite "Your guess: "
    call ReadInt
    jo   ask                    ; not a number, so ask again
    inc  tries
    cmp  eax, secret
    je   correct
    jl   low1
    mWriteLn "Too high."
    jmp  ask
low1:
    mWriteLn "Too low."
    jmp  ask

correct:
    mov  eax, lightGreen + (black * 16)
    call SetTextColor
    mWrite "Got it! Tries: "
    mov  eax, tries
    call WriteDec
    call Crlf
    mov  eax, lightGray
    call SetTextColor
    exit
main ENDP
END main
