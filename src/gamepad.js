const { spawn } = require('child_process');
const EventEmitter = require('events');

// XInput button bitmasks
const XINPUT_BUTTONS = {
  DPAD_UP: 0x0001,
  DPAD_DOWN: 0x0002,
  DPAD_LEFT: 0x0004,
  DPAD_RIGHT: 0x0008,
  MENU: 0x0010,     // Start / Menu
  VIEW: 0x0020,     // Back / View
  L3: 0x0040,
  R3: 0x0080,
  LB: 0x0100,
  RB: 0x0200,
  A: 0x1000,
  B: 0x2000,
  X: 0x4000,
  Y: 0x8000
};

const COMBO_MASKS = {
  'View + Menu': XINPUT_BUTTONS.VIEW | XINPUT_BUTTONS.MENU,
  'View + RB': XINPUT_BUTTONS.VIEW | XINPUT_BUTTONS.RB,
  'LB + RB + View': XINPUT_BUTTONS.LB | XINPUT_BUTTONS.RB | XINPUT_BUTTONS.VIEW,
  'L3 + R3': XINPUT_BUTTONS.L3 | XINPUT_BUTTONS.R3,
  'Disabled': 0
};

const PS_SCRIPT = `
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;

public static class XInputPoll {
    [StructLayout(LayoutKind.Sequential)]
    public struct XINPUT_GAMEPAD {
        public ushort wButtons;
        public byte bLeftTrigger;
        public byte bRightTrigger;
        public short sThumbLX;
        public short sThumbLY;
        public short sThumbRX;
        public short sThumbRY;
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct XINPUT_STATE {
        public uint dwPacketNumber;
        public XINPUT_GAMEPAD Gamepad;
    }

    [DllImport("xinput1_4.dll", EntryPoint = "XInputGetState")]
    private static extern uint XInputGetState14(uint dwUserIndex, out XINPUT_STATE pState);

    [DllImport("xinput9_1_0.dll", EntryPoint = "XInputGetState")]
    private static extern uint XInputGetState910(uint dwUserIndex, out XINPUT_STATE pState);

    private static bool use910 = false;

    public static int GetButtons() {
        int combined = 0;
        for (uint i = 0; i < 4; i++) {
            XINPUT_STATE st;
            uint res;
            if (!use910) {
                try {
                    res = XInputGetState14(i, out st);
                } catch {
                    use910 = true;
                    res = XInputGetState910(i, out st);
                }
            } else {
                res = XInputGetState910(i, out st);
            }
            if (res == 0) {
                combined |= st.Gamepad.wButtons;
            }
        }
        return combined;
    }
}
"@

$prev = 0
while ($true) {
    $cur = [XInputPoll]::GetButtons()
    if ($cur -ne $prev) {
        [Console]::Out.WriteLine($cur)
        [Console]::Out.Flush()
        $prev = $cur
    }
    Start-Sleep -Milliseconds 70
}
`;

class GamepadListener extends EventEmitter {
  constructor() {
    super();
    this.proc = null;
    this.comboName = 'View + Menu';
    this.wasComboPressed = false;
  }

  setCombo(name) {
    this.comboName = COMBO_MASKS[name] !== undefined ? name : 'View + Menu';
    this.wasComboPressed = false;
  }

  start() {
    if (this.proc || process.platform !== 'win32') return;
    try {
      this.proc = spawn('powershell.exe', [
        '-NoProfile',
        '-NonInteractive',
        '-WindowStyle', 'Hidden',
        '-Command', PS_SCRIPT
      ], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });

      let buffer = '';
      this.proc.stdout.on('data', (chunk) => {
        buffer += chunk.toString('utf8');
        const lines = buffer.split(/\r?\n/);
        buffer = lines.pop() || '';
        for (const line of lines) {
          const mask = parseInt(line.trim(), 10);
          if (!Number.isNaN(mask)) {
            this._handleButtons(mask);
          }
        }
      });

      this.proc.on('exit', () => {
        this.proc = null;
      });
    } catch {
      this.proc = null;
    }
  }

  _handleButtons(mask) {
    const target = COMBO_MASKS[this.comboName] || 0;
    if (!target) {
      this.wasComboPressed = false;
      return;
    }
    const isPressed = (mask & target) === target;
    if (isPressed && !this.wasComboPressed) {
      this.emit('toggle');
    }
    this.wasComboPressed = isPressed;
  }

  stop() {
    if (this.proc) {
      try { this.proc.kill(); } catch {}
      this.proc = null;
    }
  }
}

module.exports = { GamepadListener, COMBO_MASKS };
