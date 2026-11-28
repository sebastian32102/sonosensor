"""telemetria: lecturas de sensores enviadas por sonido con el modem de SonoSensor."""

from .registro import (FORMATO, MAX_LECTURAS, SENSORES, Lectura, Medida, Seguimiento,
                       codificar, decodificar)

__all__ = ["FORMATO", "MAX_LECTURAS", "SENSORES", "Lectura", "Medida", "Seguimiento",
           "codificar", "decodificar"]
