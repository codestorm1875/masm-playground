; Independent interface file for MASM Playground.
; Declares the names used by Irvine32 and Win32 console programs.

IFNDEF SMALLWIN_INCLUDED
SMALLWIN_INCLUDED = 1

.686P
IFNDEF @Model
.MODEL flat, stdcall
ELSEIF (@Model NE 7) OR ((@Interface AND 7) NE 3)
.MODEL flat, stdcall
ENDIF
.STACK 4096

DO_NOT_SHARE                    = 0
NULL                            = 0
TRUE                            = 1
FALSE                           = 0
TAB                             = 9
ENABLE_PROCESSED_INPUT          = 1
ENABLE_LINE_INPUT               = 2
ENABLE_ECHO_INPUT               = 4
ENABLE_WINDOW_INPUT             = 8
ENABLE_MOUSE_INPUT              = 16
ENABLE_PROCESSED_OUTPUT         = 1
ENABLE_WRAP_AT_EOL_OUTPUT       = 2
KEY_EVENT                       = 1
MOUSE_EVENT                     = 2
WINDOW_BUFFER_SIZE_EVENT        = 4
MENU_EVENT                      = 8
FOCUS_EVENT                     = 16
RIGHT_ALT_PRESSED               = 1
LEFT_ALT_PRESSED                = 2
RIGHT_CTRL_PRESSED              = 4
LEFT_CTRL_PRESSED               = 8
SHIFT_PRESSED                   = 10h
NUMLOCK_ON                      = 20h
SCROLLLOCK_ON                   = 40h
CAPSLOCK_ON                     = 80h
ENHANCED_KEY                    = 100h
KEY_MASKS                       = 1Fh
ALT_MASK                        = 3
CTRL_MASK                       = 0Ch
SHIFT_MASK                      = 10h
KBDOWN_FLAG                     = 1
GENERIC_READ                    = 80000000h
GENERIC_WRITE                   = 40000000h
GENERIC_EXECUTE                 = 20000000h
GENERIC_ALL                     = 10000000h
FILE_SHARE_READ                 = 1
FILE_SHARE_WRITE                = 2
FILE_SHARE_DELETE               = 4
FILE_READ_DATA                  = 1
FILE_WRITE_DATA                 = 2
FILE_APPEND_DATA                = 4
FILE_DELETE_CHILD               = 40h
FILE_ATTRIBUTE_READONLY         = 1
FILE_ATTRIBUTE_HIDDEN           = 2
FILE_ATTRIBUTE_SYSTEM           = 4
FILE_ATTRIBUTE_DIRECTORY        = 10h
FILE_ATTRIBUTE_ARCHIVE          = 20h
FILE_ATTRIBUTE_DEVICE           = 40h
FILE_ATTRIBUTE_NORMAL           = 80h
FILE_ATTRIBUTE_TEMPORARY        = 100h
FILE_ATTRIBUTE_SPARSE_FILE      = 200h
FILE_ATTRIBUTE_REPARSE_POINT    = 400h
FILE_ATTRIBUTE_COMPRESSED       = 800h
FILE_ATTRIBUTE_OFFLINE          = 1000h
FILE_ATTRIBUTE_NOT_CONTENT_INDEXED= 2000h
FILE_ATTRIBUTE_ENCRYPTED        = 4000h
CREATE_NEW                      = 1
CREATE_ALWAYS                   = 2
OPEN_EXISTING                   = 3
OPEN_ALWAYS                     = 4
TRUNCATE_EXISTING               = 5
FILE_BEGIN                      = 0
FILE_CURRENT                    = 1
FILE_END                        = 2
INVALID_HANDLE_VALUE            = -1
HEAP_NO_SERIALIZE               = 1
HEAP_GROWABLE                   = 2
HEAP_GENERATE_EXCEPTIONS        = 4
HEAP_ZERO_MEMORY                = 8
HEAP_REALLOC_IN_PLACE_ONLY      = 10h
FORMAT_MESSAGE_ALLOCATE_BUFFER  = 100h
FORMAT_MESSAGE_FROM_SYSTEM      = 1000h
MB_OK                           = 0
MB_OKCANCEL                     = 1
MB_ABORTRETRYIGNORE             = 2
MB_YESNOCANCEL                  = 3
MB_YESNO                        = 4
MB_RETRYCANCEL                  = 5
MB_CANCELTRYCONTINUE            = 6
MB_HELP                         = 4000h
MB_ICONHAND                     = 10h
MB_ICONQUESTION                 = 20h
MB_ICONEXCLAMATION              = 30h
MB_ICONASTERISK                 = 40h
MB_USERICON                     = 80h
MB_ICONWARNING                  = 30h
MB_ICONERROR                    = 10h
MB_ICONINFORMATION              = 40h
MB_ICONSTOP                     = 10h
MB_DEFBUTTON1                   = 0
MB_DEFBUTTON2                   = 100h
MB_DEFBUTTON3                   = 200h
MB_DEFBUTTON4                   = 300h
MB_APPLMODAL                    = 0
MB_SYSTEMMODAL                  = 1000h
MB_TASKMODAL                    = 2000h
IDOK                            = 1
IDCANCEL                        = 2
IDABORT                         = 3
IDRETRY                         = 4
IDIGNORE                        = 5
IDYES                           = 6
IDNO                            = 7
IDCLOSE                         = 8
IDHELP                          = 9
IDTRYAGAIN                      = 10
IDCONTINUE                      = 11
IDTIMEOUT                       = 32000

STD_INPUT_HANDLE  EQU -10
STD_OUTPUT_HANDLE EQU -11
STD_ERROR_HANDLE  EQU -12

HANDLE TEXTEQU <DWORD>
exit EQU <INVOKE ExitProcess,0>

CreateFile                      EQU <CreateFileA>
DeleteFile                      EQU <DeleteFileA>
FormatMessage                   EQU <FormatMessageA>
GetCommandLine                  EQU <GetCommandLineA>
GetModuleHandle                 EQU <GetModuleHandleA>
MessageBox                      EQU <MessageBoxA>
PeekConsoleInput                EQU <PeekConsoleInputA>
ReadConsole                     EQU <ReadConsoleA>
ReadConsoleInput                EQU <ReadConsoleInputA>
SetConsoleTitle                 EQU <SetConsoleTitleA>
WriteConsole                    EQU <WriteConsoleA>
WriteConsoleOutputCharacter     EQU <WriteConsoleOutputCharacterA>
FillConsoleOutputCharacter      EQU <FillConsoleOutputCharacterA>
wsprintf                        EQU <wsprintfA>
lstrlen                         EQU <lstrlenA>
lstrcpy                         EQU <lstrcpyA>
lstrcat                         EQU <lstrcatA>
lstrcmp                         EQU <lstrcmpA>

COORD STRUCT
    X WORD ?
    Y WORD ?
COORD ENDS

SMALL_RECT STRUCT
    Left WORD ?
    Top WORD ?
    Right WORD ?
    Bottom WORD ?
SMALL_RECT ENDS

SYSTEMTIME STRUCT
    wYear WORD ?
    wMonth WORD ?
    wDayOfWeek WORD ?
    wDay WORD ?
    wHour WORD ?
    wMinute WORD ?
    wSecond WORD ?
    wMilliseconds WORD ?
SYSTEMTIME ENDS

FILETIME STRUCT
    loDateTime DWORD ?
    hiDateTime DWORD ?
FILETIME ENDS

CONSOLE_CURSOR_INFO STRUCT
    dwSize DWORD ?
    bVisible DWORD ?
CONSOLE_CURSOR_INFO ENDS

CONSOLE_SCREEN_BUFFER_INFO STRUCT
    dwSize COORD <>
    dwCursorPosition COORD <>
    wAttributes WORD ?
    srWindow SMALL_RECT <>
    dwMaximumWindowSize COORD <>
CONSOLE_SCREEN_BUFFER_INFO ENDS

KEY_EVENT_RECORD STRUCT
    bKeyDown DWORD ?
    wRepeatCount WORD ?
    wVirtualKeyCode WORD ?
    wVirtualScanCode WORD ?
    UNION uChar
    UnicodeChar WORD ?
    AsciiChar BYTE ?
    ENDS
    dwControlKeyState DWORD ?
KEY_EVENT_RECORD ENDS

MOUSE_EVENT_RECORD STRUCT
    dwMousePosition COORD <>
    dwButtonState DWORD ?
    dwMouseControlKeyState DWORD ?
    dwEventFlags DWORD ?
MOUSE_EVENT_RECORD ENDS

WINDOW_BUFFER_SIZE_RECORD STRUCT
    dwSize COORD <>
WINDOW_BUFFER_SIZE_RECORD ENDS

MENU_EVENT_RECORD STRUCT
    dwCommandId DWORD ?
MENU_EVENT_RECORD ENDS

FOCUS_EVENT_RECORD STRUCT
    bSetFocus DWORD ?
FOCUS_EVENT_RECORD ENDS

INPUT_RECORD STRUCT
    EventType WORD ?
    ALIGN DWORD
    UNION Event
    KEY_EVENT_RECORD <>
    MOUSE_EVENT_RECORD <>
    WINDOW_BUFFER_SIZE_RECORD <>
    MENU_EVENT_RECORD <>
    FOCUS_EVENT_RECORD <>
    ENDS
INPUT_RECORD ENDS

ExitProcess PROTO, dwExitCode:DWORD
GetStdHandle PROTO, nStdHandle:DWORD
WriteConsole PROTO, hConsoleOutput:DWORD, lpBuffer:PTR BYTE, nNumberOfCharsToWrite:DWORD, lpNumberOfCharsWritten:PTR DWORD, lpReserved:DWORD
ReadConsole PROTO, hConsoleInput:DWORD, lpBuffer:PTR BYTE, nNumberOfCharsToRead:DWORD, lpNumberOfCharsRead:PTR DWORD, lpReserved:DWORD
GetConsoleMode PROTO, hConsoleHandle:DWORD, lpMode:PTR DWORD
SetConsoleMode PROTO, hConsoleHandle:DWORD, dwMode:DWORD
GetConsoleCP PROTO
GetConsoleCursorInfo PROTO, hConsoleOutput:DWORD, lpConsoleCursorInfo:PTR CONSOLE_CURSOR_INFO
SetConsoleCursorInfo PROTO, hConsoleOutput:DWORD, lpConsoleCursorInfo:PTR CONSOLE_CURSOR_INFO
SetConsoleCursorPosition PROTO, hConsoleOutput:DWORD, dwCursorPosition:COORD
GetConsoleScreenBufferInfo PROTO, hConsoleOutput:DWORD, lpConsoleScreenBufferInfo:PTR CONSOLE_SCREEN_BUFFER_INFO
SetConsoleScreenBufferSize PROTO, hConsoleOutput:DWORD, dwSize:COORD
SetConsoleTextAttribute PROTO, hConsoleOutput:DWORD, wAttributes:WORD
SetConsoleTitle PROTO, lpConsoleTitle:PTR BYTE
SetConsoleWindowInfo PROTO, hConsoleOutput:DWORD, bAbsolute:DWORD, lpConsoleWindow:PTR SMALL_RECT
WriteConsoleOutputCharacter PROTO, hConsoleOutput:DWORD, lpCharacter:PTR BYTE, nLength:DWORD, dwWriteCoord:COORD, lpNumberOfCharsWritten:PTR DWORD
WriteConsoleOutputAttribute PROTO, hConsoleOutput:DWORD, lpAttribute:PTR WORD, nLength:DWORD, dwWriteCoord:COORD, lpNumberOfAttrsWritten:PTR DWORD
FillConsoleOutputCharacter PROTO, hConsoleOutput:DWORD, cCharacter:BYTE, nLength:DWORD, dwWriteCoord:COORD, lpNumberOfCharsWritten:PTR DWORD
FillConsoleOutputAttribute PROTO, hConsoleOutput:DWORD, wAttribute:WORD, nLength:DWORD, dwWriteCoord:COORD, lpNumberOfAttrsWritten:PTR DWORD
PeekConsoleInput PROTO, hConsoleInput:DWORD, lpBuffer:PTR BYTE, nLength:DWORD, lpNumberOfEventsRead:PTR DWORD
ReadConsoleInput PROTO, hConsoleInput:DWORD, lpBuffer:PTR INPUT_RECORD, nLength:DWORD, lpNumberOfEventsRead:PTR DWORD
GetNumberOfConsoleInputEvents PROTO, hConsoleInput:DWORD, lpCount:PTR DWORD
FlushConsoleInputBuffer PROTO, hConsoleInput:DWORD
GetKeyState PROTO, nVirtKey:DWORD
CreateFile PROTO, lpFilename:PTR BYTE, dwDesiredAccess:DWORD, dwShareMode:DWORD, lpSecurityAttributes:DWORD, dwCreationDisposition:DWORD, dwFlagsAndAttributes:DWORD, hTemplateFile:DWORD
DeleteFile PROTO, lpFilename:PTR BYTE
CloseHandle PROTO, hObject:DWORD
ReadFile PROTO, hFile:DWORD, lpBuffer:PTR BYTE, nNumberOfBytesToRead:DWORD, lpNumberOfBytesRead:PTR DWORD, lpOverlapped:PTR DWORD
WriteFile PROTO, hFile:DWORD, lpBuffer:PTR BYTE, nNumberOfBytesToWrite:DWORD, lpNumberOfBytesWritten:PTR DWORD, lpOverlapped:PTR DWORD
SetFilePointer PROTO, hFile:DWORD, lDistanceToMove:SDWORD, lpDistanceToMoveHigh:PTR SDWORD, dwMoveMethod:DWORD
GetFileSize PROTO, hFile:DWORD, lpFileSizeHigh:PTR DWORD
GetFileTime PROTO, hFile:DWORD, pCreationTime:PTR FILETIME, pLastAccessTime:PTR FILETIME, pLastWriteTime:PTR FILETIME
FileTimeToSystemTime PROTO, lpFileTime:PTR FILETIME, lpSystemTime:PTR SYSTEMTIME
FileTimeToDosDateTime PROTO, lpFileTime:PTR FILETIME, lpFatDate:PTR WORD, lpFatTime:PTR WORD
SystemTimeToFileTime PROTO, lpSystemTime:PTR SYSTEMTIME, lpFileTime:PTR FILETIME
GetLocalTime PROTO, lpSystemTime:PTR SYSTEMTIME
SetLocalTime PROTO, lpSystemTime:PTR SYSTEMTIME
GetSystemTime PROTO, lpSystemTime:PTR SYSTEMTIME
GetTickCount PROTO
Sleep PROTO, dwMilliseconds:DWORD
GetProcessHeap PROTO
HeapCreate PROTO, flOptions:DWORD, dwInitialSize:DWORD, dwMaximumSize:DWORD
HeapDestroy PROTO, hHeap:DWORD
HeapAlloc PROTO, hHeap:DWORD, dwFlags:DWORD, dwBytes:DWORD
HeapFree PROTO, hHeap:DWORD, dwFlags:DWORD, lpMem:DWORD
HeapSize PROTO, hHeap:DWORD, dwFlags:DWORD, pMem:DWORD
LocalFree PROTO, hMem:DWORD
GetCommandLine PROTO
GetModuleHandle PROTO, lpModuleName:PTR BYTE
GetLastError PROTO
SetLastError PROTO, dwErrCode:DWORD
FormatMessage PROTO, dwFlags:DWORD, lpSource:DWORD, dwMsgID:DWORD, dwLanguageID:DWORD, lpBuffer:PTR BYTE, nSize:DWORD, va_list:DWORD
MessageBox PROTO, hWnd:DWORD, lpText:PTR BYTE, lpCaption:PTR BYTE, uType:DWORD
lstrlen PROTO, lpString:PTR BYTE
lstrcpy PROTO, lpTarget:PTR BYTE, lpSource:PTR BYTE
lstrcat PROTO, lpTarget:PTR BYTE, lpSource:PTR BYTE
lstrcmp PROTO, lpString1:PTR BYTE, lpString2:PTR BYTE
wsprintf PROTO C lpOut:PTR BYTE, lpFmt:PTR BYTE, vars:VARARG
printf PROTO C format:PTR BYTE, args:VARARG
scanf PROTO C format:PTR BYTE, args:VARARG

ENDIF
