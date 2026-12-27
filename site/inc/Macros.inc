; Independent interface file for MASM Playground.
; Declares the names used by Irvine32 and Win32 console programs.

IFNDEF MACROS_INCLUDED
MACROS_INCLUDED = 1

IsDefined MACRO symbol
    IFDEF symbol
        EXITM <-1>
    ENDIF
    EXITM <0>
ENDM

mWriteString MACRO buffer:REQ
    push edx
    mov edx, OFFSET buffer
    call WriteString
    pop edx
ENDM

mWrite MACRO text:REQ
    LOCAL literal
    .data
    literal BYTE text, 0
    .code
    mWriteString literal
ENDM

mWriteLn MACRO text:REQ
    mWrite text
    call Crlf
ENDM

mWriteSpace MACRO count:=<1>
    LOCAL blanks
    .data
    blanks BYTE count DUP(' '), 0
    .code
    mWriteString blanks
ENDM

mReadString MACRO varName:REQ
    push edx
    push ecx
    mov ecx, SIZEOF varName
    mov edx, OFFSET varName
    call ReadString
    pop ecx
    pop edx
ENDM

mGotoxy MACRO X:REQ, Y:REQ
    push edx
    mov dh, Y
    mov dl, X
    call Gotoxy
    pop edx
ENDM

mDumpMem MACRO address:REQ, itemCount:REQ, componentSize:REQ
    push esi
    push ecx
    push ebx
    mov esi, address
    mov ecx, itemCount
    mov ebx, componentSize
    call DumpMem
    pop ebx
    pop ecx
    pop esi
ENDM

mDump MACRO varName:REQ, useLabel
    call Crlf
    IFB <useLabel>
        mWrite " "
    ELSE
        mWrite "Variable name: &varName"
    ENDIF
    mDumpMem OFFSET varName, LENGTHOF varName, TYPE varName
ENDM

mShowRegister MACRO regName, regValue
    LOCAL caption
    .data
    caption BYTE "  &regName=", 0
    .code
    mWriteString caption
    push eax
    mov eax, regValue
    call WriteHex
    pop eax
ENDM

mShow MACRO itsName:REQ, format:=<HIN>
    LOCAL caption, bytes
    .data
    caption BYTE "  &itsName = ", 0
    .code
    pushfd
    pushad
    bytes = 0
    IF (OPATTR (itsName)) AND 10h
        FOR segreg, <cs,ds,es,fs,gs,ss>
            IFIDNI <segreg>, <itsName>
                bytes = 2
                mov ax, itsName
                movzx ecx, ax
                movsx edx, ax
            ENDIF
        ENDM
    ENDIF
    IF bytes EQ 0
        bytes = TYPE itsName
        IF bytes EQ 4
            push DWORD PTR itsName
            pop ecx
            mov edx, ecx
        ELSE
            push eax
            movzx eax, itsName
            xchg eax, [esp]
            movsx edx, itsName
            pop ecx
        ENDIF
    ENDIF
    mWriteString caption
    mov ebx, bytes
    FORC code, <format>
        IFIDNI <code>, <H>
            mov eax, ecx
            call WriteHexB
            mWrite "h  "
        ELSEIFIDNI <code>, <D>
            mov eax, ecx
            call WriteDec
            mWrite "d  "
        ELSEIFIDNI <code>, <I>
            mov eax, edx
            call WriteInt
            mWrite "d  "
        ELSEIFIDNI <code>, <B>
            mov eax, ecx
            call WriteBinB
            mWrite "b  "
        ELSEIFIDNI <code>, <N>
            call Crlf
        ENDIF
    ENDM
    popad
    popfd
ENDM

Startup MACRO
ENDM

ENDIF
