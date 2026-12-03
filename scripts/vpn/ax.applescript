-- Small helpers for driving the NordVPN window through accessibility.
--   osascript scripts/vpn/ax.applescript list            → every button/text/field with its position
--   osascript scripts/vpn/ax.applescript press X Y       → press the button whose box contains screen point X,Y
--   osascript scripts/vpn/ax.applescript type "text"     → focus the search field and type
on run argv
  set cmd to item 1 of argv
  tell application "NordVPN" to activate
  delay 0.7
  tell application "System Events" to tell process "NordVPN"
    set els to entire contents of window 1
    if cmd is "list" then
      set out to ""
      repeat with e in els
        try
          set r to role of e as text
          if r is in {"AXButton", "AXTextField", "AXStaticText", "AXLink", "AXHeading", "AXCheckBox", "AXRadioButton", "AXPopUpButton"} then
            set p to position of e
            set s to size of e
            set v to ""
            try
              set v to (value of e) as text
            end try
            set out to out & r & " @" & (item 1 of p) & "," & (item 2 of p) & " " & (item 1 of s) & "x" & (item 2 of s) & " | " & v & linefeed
          end if
        end try
      end repeat
      return out
    else if cmd is "press" then
      set tx to (item 2 of argv) as integer
      set ty to (item 3 of argv) as integer
      repeat with e in els
        try
          if (role of e as text) is "AXButton" then
            set p to position of e
            set s to size of e
            if tx ≥ (item 1 of p) and tx ≤ ((item 1 of p) + (item 1 of s)) and ty ≥ (item 2 of p) and ty ≤ ((item 2 of p) + (item 2 of s)) then
              perform action "AXPress" of e
              return "pressed @" & (item 1 of p) & "," & (item 2 of p)
            end if
          end if
        end try
      end repeat
      return "no button at " & tx & "," & ty
    else if cmd is "type" then
      repeat with e in els
        try
          if (role of e as text) is "AXTextField" then
            set focused of e to true
            delay 0.3
            keystroke "a" using command down
            keystroke (item 2 of argv)
            return "typed"
          end if
        end try
      end repeat
      return "no text field"
    end if
  end tell
end run
