"""Optional local LCD readout; disabled until confirmed.
No actuator writes. 16-column formatting avoids overflow of LCD1602.
"""
from config import yolouno as board

class OptionalLCD:
    def __init__(self):
        self.lcd = None
        self.page = 0
        if board.HARDWARE_VERIFIED and board.LCD_READOUT_ENABLED:
            from lcd1602 import LCD1602
            self.lcd = LCD1602()
    def display(self, values):
        if self.lcd is None:return
        pages = [
          ("Nhiet do", values.get("temperature"), "C"),
          ("Am dat", values.get("soilOne"), "%"),
          ("CO2", values.get("co2Ppm"), "ppm"),
          ("Anh sang", values.get("lightLux"), "lux")]
        name,value,unit = pages[self.page % len(pages)]
        self.page += 1
        try:
            self.lcd.clear()
            self.lcd.show(name[:16], 0, 0)
            self.lcd.show(("--" if value is None else str(round(value,1)))[:10]+" "+unit, 1, 0)
        except Exception as exc:
            print("LCD FAIL:", repr(exc))
