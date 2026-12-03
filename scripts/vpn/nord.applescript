-- Drive the NordVPN window through accessibility (its buttons have no names, so they are
-- recognised by size): the main button is 48 pt tall and over 200 pt wide ("Secure my
-- connection" = 320 wide when disconnected, "Pause" = 260 when connected); the power button is
-- 48×48; the "Recents" cards are 152×96, left to right.
--   osascript scripts/vpn/nord.applescript status       → connected | disconnected | unknown
--   osascript scripts/vpn/nord.applescript disconnect
--   osascript scripts/vpn/nord.applescript card 2       → press the 2nd Recents card
on run argv
  set cmd to item 1 of argv
  tell application "NordVPN" to activate
  delay 0.8
  tell application "System Events" to tell process "NordVPN"
    if (count of windows) is 0 then return "no-window"
    set els to entire contents of window 1
    set mainWidth to 0
    set powerButton to missing value
    set cards to {}
    repeat with e in els
      try
        if (role of e as text) is "AXButton" then
          set s to size of e
          set w to item 1 of s
          set h to item 2 of s
          if h is 48 and w > 200 and mainWidth is 0 then set mainWidth to w
          if h is 48 and w is 48 and powerButton is missing value then set powerButton to e
          if w is 152 and h is 96 then set end of cards to e
        end if
      end try
    end repeat
    set state to "unknown"
    if mainWidth ≥ 300 then set state to "disconnected"
    if mainWidth > 200 and mainWidth < 300 and powerButton is not missing value then set state to "connected"
    if cmd is "status" then return state & " cards=" & (count of cards)
    if cmd is "disconnect" then
      if state is not "connected" then return "already " & state
      perform action "AXPress" of powerButton
      return "pressed disconnect"
    end if
    if cmd is "card" then
      set n to (item 2 of argv) as integer
      if n > (count of cards) then return "no card " & n
      perform action "AXPress" of (item n of cards)
      return "pressed card " & n
    end if
  end tell
end run
