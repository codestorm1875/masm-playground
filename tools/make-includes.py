#!/usr/bin/env python3
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / "site" / "inc"

NOTE = "; Independent interface file for MASM Playground.\n; Declares the names used by Irvine32 and Win32 console programs.\n\n"


def constants(text):
    return "\n".join(f"{n.strip():<32}= {v.strip()}" for n, v in
                     (part.split("=") for part in text.replace("\n", ",").split(",") if "=" in part)) + "\n"


def protos(text):
    out = []
    for line in filter(None, map(str.strip, text.splitlines())):
        head, _, args = line.partition(":")
        name, _, kind = head.partition("/")
        params = [a.strip() for a in args.split(",") if a.strip()]
        kinds = {"p": "PTR BYTE", "d": "DWORD", "D": "PTR DWORD", "w": "WORD", "W": "PTR WORD", "b": "BYTE",
                 "c": "COORD", "q": "PTR QWORD", "s": "SDWORD", "S": "PTR SDWORD", "v": "VARARG",
                 "t": "PTR SYSTEMTIME", "f": "PTR FILETIME", "i": "PTR CONSOLE_CURSOR_INFO",
                 "B": "PTR CONSOLE_SCREEN_BUFFER_INFO", "I": "PTR INPUT_RECORD", "R": "PTR SMALL_RECT"}
        decl = ", ".join(f"{p.split()[0]}:{kinds[p.split()[1]]}" for p in params)
        out.append(f"{name} PROTO{' C' if kind == 'C' else ''}{(' ' if kind == 'C' else ', ') + decl if decl else ''}")
    return "\n".join(out) + "\n"


def struct(name, fields):
    body = "\n".join("    " + f.strip() for f in fields.strip().splitlines())
    return f"{name} STRUCT\n{body}\n{name} ENDS\n\n"


small = NOTE + """IFNDEF SMALLWIN_INCLUDED
SMALLWIN_INCLUDED = 1

.686P
IFNDEF @Model
.MODEL flat, stdcall
ELSEIF (@Model NE 7) OR ((@Interface AND 7) NE 3)
.MODEL flat, stdcall
ENDIF
.STACK 4096

""" + constants("""
DO_NOT_SHARE=0, NULL=0, TRUE=1, FALSE=0, TAB=9
ENABLE_PROCESSED_INPUT=1, ENABLE_LINE_INPUT=2, ENABLE_ECHO_INPUT=4, ENABLE_WINDOW_INPUT=8, ENABLE_MOUSE_INPUT=16
ENABLE_PROCESSED_OUTPUT=1, ENABLE_WRAP_AT_EOL_OUTPUT=2
KEY_EVENT=1, MOUSE_EVENT=2, WINDOW_BUFFER_SIZE_EVENT=4, MENU_EVENT=8, FOCUS_EVENT=16
RIGHT_ALT_PRESSED=1, LEFT_ALT_PRESSED=2, RIGHT_CTRL_PRESSED=4, LEFT_CTRL_PRESSED=8, SHIFT_PRESSED=10h
NUMLOCK_ON=20h, SCROLLLOCK_ON=40h, CAPSLOCK_ON=80h, ENHANCED_KEY=100h
KEY_MASKS=1Fh, ALT_MASK=3, CTRL_MASK=0Ch, SHIFT_MASK=10h, KBDOWN_FLAG=1
GENERIC_READ=80000000h, GENERIC_WRITE=40000000h, GENERIC_EXECUTE=20000000h, GENERIC_ALL=10000000h
FILE_SHARE_READ=1, FILE_SHARE_WRITE=2, FILE_SHARE_DELETE=4
FILE_READ_DATA=1, FILE_WRITE_DATA=2, FILE_APPEND_DATA=4, FILE_DELETE_CHILD=40h
FILE_ATTRIBUTE_READONLY=1, FILE_ATTRIBUTE_HIDDEN=2, FILE_ATTRIBUTE_SYSTEM=4, FILE_ATTRIBUTE_DIRECTORY=10h
FILE_ATTRIBUTE_ARCHIVE=20h, FILE_ATTRIBUTE_DEVICE=40h, FILE_ATTRIBUTE_NORMAL=80h, FILE_ATTRIBUTE_TEMPORARY=100h
FILE_ATTRIBUTE_SPARSE_FILE=200h, FILE_ATTRIBUTE_REPARSE_POINT=400h, FILE_ATTRIBUTE_COMPRESSED=800h
FILE_ATTRIBUTE_OFFLINE=1000h, FILE_ATTRIBUTE_NOT_CONTENT_INDEXED=2000h, FILE_ATTRIBUTE_ENCRYPTED=4000h
CREATE_NEW=1, CREATE_ALWAYS=2, OPEN_EXISTING=3, OPEN_ALWAYS=4, TRUNCATE_EXISTING=5
FILE_BEGIN=0, FILE_CURRENT=1, FILE_END=2, INVALID_HANDLE_VALUE=-1
HEAP_NO_SERIALIZE=1, HEAP_GROWABLE=2, HEAP_GENERATE_EXCEPTIONS=4, HEAP_ZERO_MEMORY=8, HEAP_REALLOC_IN_PLACE_ONLY=10h
FORMAT_MESSAGE_ALLOCATE_BUFFER=100h, FORMAT_MESSAGE_FROM_SYSTEM=1000h
MB_OK=0, MB_OKCANCEL=1, MB_ABORTRETRYIGNORE=2, MB_YESNOCANCEL=3, MB_YESNO=4, MB_RETRYCANCEL=5
MB_CANCELTRYCONTINUE=6, MB_HELP=4000h
MB_ICONHAND=10h, MB_ICONQUESTION=20h, MB_ICONEXCLAMATION=30h, MB_ICONASTERISK=40h, MB_USERICON=80h
MB_ICONWARNING=30h, MB_ICONERROR=10h, MB_ICONINFORMATION=40h, MB_ICONSTOP=10h
MB_DEFBUTTON1=0, MB_DEFBUTTON2=100h, MB_DEFBUTTON3=200h, MB_DEFBUTTON4=300h
MB_APPLMODAL=0, MB_SYSTEMMODAL=1000h, MB_TASKMODAL=2000h
IDOK=1, IDCANCEL=2, IDABORT=3, IDRETRY=4, IDIGNORE=5, IDYES=6, IDNO=7, IDCLOSE=8, IDHELP=9
IDTRYAGAIN=10, IDCONTINUE=11, IDTIMEOUT=32000
""") + """
STD_INPUT_HANDLE  EQU -10
STD_OUTPUT_HANDLE EQU -11
STD_ERROR_HANDLE  EQU -12

HANDLE TEXTEQU <DWORD>
exit EQU <INVOKE ExitProcess,0>

""" + "".join(f"{n:<32}EQU <{n}A>\n" for n in """CreateFile DeleteFile FormatMessage GetCommandLine GetModuleHandle MessageBox
PeekConsoleInput ReadConsole ReadConsoleInput SetConsoleTitle WriteConsole WriteConsoleOutputCharacter
FillConsoleOutputCharacter wsprintf lstrlen lstrcpy lstrcat lstrcmp""".split()) + "\n" + \
    struct("COORD", "X WORD ?\nY WORD ?") + \
    struct("SMALL_RECT", "Left WORD ?\nTop WORD ?\nRight WORD ?\nBottom WORD ?") + \
    struct("SYSTEMTIME", "\n".join(f"{n} WORD ?" for n in
           "wYear wMonth wDayOfWeek wDay wHour wMinute wSecond wMilliseconds".split())) + \
    struct("FILETIME", "loDateTime DWORD ?\nhiDateTime DWORD ?") + \
    struct("CONSOLE_CURSOR_INFO", "dwSize DWORD ?\nbVisible DWORD ?") + \
    struct("CONSOLE_SCREEN_BUFFER_INFO", "dwSize COORD <>\ndwCursorPosition COORD <>\nwAttributes WORD ?\n"
           "srWindow SMALL_RECT <>\ndwMaximumWindowSize COORD <>") + \
    struct("KEY_EVENT_RECORD", "bKeyDown DWORD ?\nwRepeatCount WORD ?\nwVirtualKeyCode WORD ?\nwVirtualScanCode WORD ?\n"
           "UNION uChar\n    UnicodeChar WORD ?\n    AsciiChar BYTE ?\nENDS\ndwControlKeyState DWORD ?") + \
    struct("MOUSE_EVENT_RECORD", "dwMousePosition COORD <>\ndwButtonState DWORD ?\ndwMouseControlKeyState DWORD ?\ndwEventFlags DWORD ?") + \
    struct("WINDOW_BUFFER_SIZE_RECORD", "dwSize COORD <>") + \
    struct("MENU_EVENT_RECORD", "dwCommandId DWORD ?") + \
    struct("FOCUS_EVENT_RECORD", "bSetFocus DWORD ?") + \
    struct("INPUT_RECORD", "EventType WORD ?\nALIGN DWORD\nUNION Event\n    KEY_EVENT_RECORD <>\n    MOUSE_EVENT_RECORD <>\n"
           "    WINDOW_BUFFER_SIZE_RECORD <>\n    MENU_EVENT_RECORD <>\n    FOCUS_EVENT_RECORD <>\nENDS") + \
    protos("""
ExitProcess: dwExitCode d
GetStdHandle: nStdHandle d
WriteConsole: hConsoleOutput d, lpBuffer p, nNumberOfCharsToWrite d, lpNumberOfCharsWritten D, lpReserved d
ReadConsole: hConsoleInput d, lpBuffer p, nNumberOfCharsToRead d, lpNumberOfCharsRead D, lpReserved d
GetConsoleMode: hConsoleHandle d, lpMode D
SetConsoleMode: hConsoleHandle d, dwMode d
GetConsoleCP
GetConsoleCursorInfo: hConsoleOutput d, lpConsoleCursorInfo i
SetConsoleCursorInfo: hConsoleOutput d, lpConsoleCursorInfo i
SetConsoleCursorPosition: hConsoleOutput d, dwCursorPosition c
GetConsoleScreenBufferInfo: hConsoleOutput d, lpConsoleScreenBufferInfo B
SetConsoleScreenBufferSize: hConsoleOutput d, dwSize c
SetConsoleTextAttribute: hConsoleOutput d, wAttributes w
SetConsoleTitle: lpConsoleTitle p
SetConsoleWindowInfo: hConsoleOutput d, bAbsolute d, lpConsoleWindow R
WriteConsoleOutputCharacter: hConsoleOutput d, lpCharacter p, nLength d, dwWriteCoord c, lpNumberOfCharsWritten D
WriteConsoleOutputAttribute: hConsoleOutput d, lpAttribute W, nLength d, dwWriteCoord c, lpNumberOfAttrsWritten D
FillConsoleOutputCharacter: hConsoleOutput d, cCharacter b, nLength d, dwWriteCoord c, lpNumberOfCharsWritten D
FillConsoleOutputAttribute: hConsoleOutput d, wAttribute w, nLength d, dwWriteCoord c, lpNumberOfAttrsWritten D
PeekConsoleInput: hConsoleInput d, lpBuffer p, nLength d, lpNumberOfEventsRead D
ReadConsoleInput: hConsoleInput d, lpBuffer I, nLength d, lpNumberOfEventsRead D
GetNumberOfConsoleInputEvents: hConsoleInput d, lpCount D
FlushConsoleInputBuffer: hConsoleInput d
GetKeyState: nVirtKey d
CreateFile: lpFilename p, dwDesiredAccess d, dwShareMode d, lpSecurityAttributes d, dwCreationDisposition d, dwFlagsAndAttributes d, hTemplateFile d
DeleteFile: lpFilename p
CloseHandle: hObject d
ReadFile: hFile d, lpBuffer p, nNumberOfBytesToRead d, lpNumberOfBytesRead D, lpOverlapped D
WriteFile: hFile d, lpBuffer p, nNumberOfBytesToWrite d, lpNumberOfBytesWritten D, lpOverlapped D
SetFilePointer: hFile d, lDistanceToMove s, lpDistanceToMoveHigh S, dwMoveMethod d
GetFileSize: hFile d, lpFileSizeHigh D
GetFileTime: hFile d, pCreationTime f, pLastAccessTime f, pLastWriteTime f
FileTimeToSystemTime: lpFileTime f, lpSystemTime t
FileTimeToDosDateTime: lpFileTime f, lpFatDate W, lpFatTime W
SystemTimeToFileTime: lpSystemTime t, lpFileTime f
GetLocalTime: lpSystemTime t
SetLocalTime: lpSystemTime t
GetSystemTime: lpSystemTime t
GetTickCount
Sleep: dwMilliseconds d
GetProcessHeap
HeapCreate: flOptions d, dwInitialSize d, dwMaximumSize d
HeapDestroy: hHeap d
HeapAlloc: hHeap d, dwFlags d, dwBytes d
HeapFree: hHeap d, dwFlags d, lpMem d
HeapSize: hHeap d, dwFlags d, pMem d
LocalFree: hMem d
GetCommandLine
GetModuleHandle: lpModuleName p
GetLastError
SetLastError: dwErrCode d
FormatMessage: dwFlags d, lpSource d, dwMsgID d, dwLanguageID d, lpBuffer p, nSize d, va_list d
MessageBox: hWnd d, lpText p, lpCaption p, uType d
lstrlen: lpString p
lstrcpy: lpTarget p, lpSource p
lstrcat: lpTarget p, lpSource p
lstrcmp: lpString1 p, lpString2 p
wsprintf/C: lpOut p, lpFmt p, vars v
printf/C: format p, args v
scanf/C: format p, args v
""") + "\nENDIF\n"

colors = "black blue green cyan red magenta brown lightGray gray lightBlue lightGreen lightCyan lightRed lightMagenta yellow white".split()
irvine = NOTE + """IFNDEF IRVINE32_INCLUDED
IRVINE32_INCLUDED = 1

INCLUDE SmallWin.inc
INCLUDE VirtualKeys.inc

""" + protos("""
CloseFile
Clrscr
CreateOutputFile
Crlf
Delay
DumpMem
DumpRegs
GetCommandTail
GetDateTime: startTime q
GetMaxXY
GetMseconds
GetTextColor
Gotoxy
IsDigit
MsgBox
MsgBoxAsk
OpenInputFile
ParseDecimal32
ParseInteger32
Random32
RandomRange
Randomize
ReadChar
ReadDec
ReadFloat
ReadFromFile
ReadHex
ReadInt
ReadKey
ReadKeyFlush
ReadString
SetTextColor
ShowFPUStack
StrLength
Str_compare: string1 p, string2 p
Str_copy: source p, target p
Str_length: pString p
Str_trim: pString p, char b
Str_ucase: pString p
WaitMsg
WriteBin
WriteBinB
WriteChar
WriteDec
WriteFloat
WriteHex
WriteHexB
WriteInt
WriteStackFrame: numParam d, numLocalVal d, numSavedReg d
WriteStackFrameName: numParam d, numLocalVal d, numSavedReg d, procName p
WriteString
WriteToFile
WriteWindowsMsg
""") + "\n" + constants(",".join(f"{c}={i}" for i, c in enumerate(colors))) + "\n" + \
    struct("FPU_ENVIRON", "controlWord WORD ?\nALIGN DWORD\nstatusWord WORD ?\nALIGN DWORD\ntagWord WORD ?\nALIGN DWORD\n"
           "instrPointerOffset DWORD ?\ninstrPointerSelector DWORD ?\noperandPointerOffset DWORD ?\n"
           "operandPointerSelector WORD ?\nWORD ?") + "ENDIF\n"

keys = {"LBUTTON": 1, "RBUTTON": 2, "CANCEL": 3, "BACK": 8, "TAB": 9, "CLEAR": 12, "RETURN": 13, "SHIFT": 16, "CONTROL": 17,
        "MENU": 18, "PAUSE": 19, "CAPITAL": 20, "ESCAPE": 27, "SPACE": 32, "PRIOR": 33, "NEXT": 34, "END": 35, "HOME": 36,
        "LEFT": 37, "UP": 38, "RIGHT": 39, "DOWN": 40, "SELECT": 41, "PRINT": 42, "EXECUTE": 43, "SNAPSHOT": 44,
        "INSERT": 45, "DELETE": 46, "HELP": 47, "MULTIPLY": 0x6A, "ADD": 0x6B, "SEPARATOR": 0x6C, "SUBTRACT": 0x6D,
        "DECIMAL": 0x6E, "DIVIDE": 0x6F, "NUMLOCK": 0x90, "SCROLL": 0x91, "LSHIFT": 0xA0, "RSHIFT": 0xA1,
        "LCONTROL": 0xA2, "RCONTROL": 0xA3, "LMENU": 0xA4, "RMENU": 0xA5, "11": 0xBD, "12": 0xBB}
keys |= {f"NUMPAD{i}": 0x60 + i for i in range(10)} | {f"F{i}": 0x6F + i for i in range(1, 25)}
virtual = NOTE + "IFNDEF VIRTUALKEYS_INCLUDED\nVIRTUALKEYS_INCLUDED = 1\n\n" + \
    "".join(f"{'VK_' + n:<32}= {v}\n" for n, v in keys.items()) + "\nENDIF\n"

macros = NOTE + """IFNDEF MACROS_INCLUDED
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
"""

OUT.mkdir(parents=True, exist_ok=True)
for name, text in {"SmallWin.inc": small, "Irvine32.inc": irvine, "VirtualKeys.inc": virtual, "Macros.inc": macros}.items():
    (OUT / name).write_text(text.replace("\n", "\r\n"), newline="")
