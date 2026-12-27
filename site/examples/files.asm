; Writes a text file, then reads it back. The file appears as a new tab.
INCLUDE Irvine32.inc
INCLUDE Macros.inc

.data
filename BYTE "notes.txt", 0
notes    BYTE "Written by an assembly program.", 0dh, 0ah
notesSize = $ - notes
buffer   BYTE 200 DUP(0)
handle1  DWORD ?

.code
main PROC
    mov  edx, OFFSET filename
    call CreateOutputFile
    mov  handle1, eax
    mov  edx, OFFSET notes
    mov  ecx, notesSize
    call WriteToFile
    mWrite "Bytes written: "
    call WriteDec
    call Crlf
    mov  eax, handle1
    call CloseFile

    mov  edx, OFFSET filename
    call OpenInputFile
    .IF eax == INVALID_HANDLE_VALUE
        call WriteWindowsMsg
        exit
    .ENDIF
    mov  handle1, eax
    mov  edx, OFFSET buffer
    mov  ecx, SIZEOF buffer - 1
    call ReadFromFile
    mov  edx, OFFSET buffer
    call WriteString
    mov  eax, handle1
    call CloseFile
    exit
main ENDP
END main
