; Area of a circle using the floating-point unit.
INCLUDE Irvine32.inc
INCLUDE Macros.inc

.code
main PROC
    finit
    mWrite "Radius: "
    call ReadFloat              ; ST(0) = radius
    fmul st(0), st(0)           ; radius squared
    fldpi
    fmul                        ; times pi
    mWrite "Area: "
    call WriteFloat
    call Crlf
    exit
main ENDP
END main
