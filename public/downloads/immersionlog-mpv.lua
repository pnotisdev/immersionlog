--[[
  immersionlog.lua — Official mpv auto-tracker for immersionlog.com
  Tracks unpaused playback seconds per file (immune to seeking), counts completed
  episodes when watched >= 70%, and sends sessions to /api/ext/webhook.

  Install:
    1. Save this file to ~/.config/mpv/scripts/immersionlog.lua
    2. Create ~/.config/mpv/script-opts/immersionlog.conf:
         api_key=ilx_your_connection_key_here
         api_url=https://immersionlog.com
         min_seconds=60
         media_type=anime
         count_episodes=yes
    3. Watch anime/dramas in mpv as usual (or press Ctrl+Shift+L to flush anytime).
]]

local mp = require("mp")
local options = require("mp.options")

local opts = {
  api_key = "",
  api_url = "https://immersionlog.com",
  min_seconds = 60,
  media_type = "anime",
  count_episodes = true,
}
options.read_options(opts, "immersionlog")

-- Everyone with an account on a Linux or Mac computer can see what programs were started
-- with, so the key goes to curl through its standard input. mpv can't do that on Windows,
-- nor before 0.33.
local major, minor = mp.get_property("mpv-version", ""):match("(%d+)%.(%d+)")
local key_on_stdin = package.config:sub(1, 1) == "/" and (major ~= "0" or tonumber(minor) >= 33)

local state = {
  title = nil,
  active_seconds = 0,
  paused = true,
  last_tick = nil,
  duration = nil,
  max_pos = 0,
  started_at = nil,
}

local function reset_state()
  state.title = nil
  state.active_seconds = 0
  state.paused = true
  state.last_tick = nil
  state.duration = nil
  state.max_pos = 0
  state.started_at = nil
end

local function iso_utc_now(offset_sec)
  return os.date("!%Y-%m-%dT%H:%M:%SZ", os.time() - math.floor(offset_sec or 0))
end

local function accumulate()
  if state.title and not state.paused and state.last_tick then
    local now = mp.get_time()
    local delta = now - state.last_tick
    if delta > 0 and delta < 15 then
      state.active_seconds = state.active_seconds + delta
    end
    state.last_tick = now
  else
    state.last_tick = mp.get_time()
  end
end

local function json_escape(s)
  return tostring(s)
    :gsub("\\", "\\\\")
    :gsub('"', '\\"')
    :gsub("\n", "\\n")
    :gsub("\r", "\\r")
    :gsub("\t", "\\t")
end

local function flush_session(show_osd)
  accumulate()
  if not opts.api_key or opts.api_key == "" then
    if show_osd then mp.osd_message("immersionlog: set api_key in script-opts/immersionlog.conf", 3) end
    reset_state()
    return
  end
  if not state.title or state.active_seconds < opts.min_seconds then
    if show_osd then mp.osd_message("immersionlog: under minimum duration, skipped", 2) end
    reset_state()
    return
  end

  local secs = math.floor(state.active_seconds)
  local title = state.title
  local started_at = state.started_at or iso_utc_now(secs)
  local watched_episode = false
  if opts.count_episodes and state.duration and state.duration > 60 then
    if (state.max_pos / state.duration) >= 0.7 or (secs / state.duration) >= 0.7 then
      watched_episode = true
    end
  end

  local fields = {
    '"tool":"mpv"',
    '"mediaType":"' .. json_escape(opts.media_type) .. '"',
    '"title":"' .. json_escape(title) .. '"',
    '"durationSeconds":' .. tostring(secs),
    '"startedAt":"' .. json_escape(started_at) .. '"',
  }
  if watched_episode then
    table.insert(fields, '"amount":1')
    table.insert(fields, '"amountUnit":"episodes"')
  end
  local payload = "{" .. table.concat(fields, ",") .. "}"

  local endpoint = opts.api_url:gsub("/+$", "") .. "/api/ext/webhook"
  local auth = "Authorization: Bearer " .. opts.api_key
  local command = {
    name = "subprocess",
    playback_only = false,
    capture_stdout = true,
    capture_stderr = true,
    args = {
      "curl",
      "-sS",
      "-m",
      "10",
      "-X",
      "POST",
      endpoint,
      "-H",
      "Content-Type: application/json",
      "-d",
      payload,
      key_on_stdin and "-K" or "-H",
      key_on_stdin and "-" or auth,
    },
  }
  if key_on_stdin then command.stdin_data = 'header = "' .. auth:gsub('[\\"%c]', "") .. '"\n' end
  mp.command_native_async(command, function(success, result)
    if show_osd then
      if success and result and result.status == 0 then
        mp.osd_message(string.format("immersionlog: logged %dm of %s", math.floor(secs / 60), title), 3)
      else
        mp.osd_message("immersionlog: failed to reach server", 3)
      end
    end
  end)

  reset_state()
end

mp.register_event("file-loaded", function()
  if state.title then
    flush_session(false)
  end
  local media_title = mp.get_property("media-title") or mp.get_property("filename")
  state.title = media_title
  state.active_seconds = 0
  state.paused = mp.get_property_bool("pause", false)
  state.last_tick = mp.get_time()
  state.duration = mp.get_property_number("duration")
  state.max_pos = 0
  state.started_at = iso_utc_now(0)
end)

mp.observe_property("pause", "bool", function(_, is_paused)
  accumulate()
  state.paused = is_paused == true
  state.last_tick = mp.get_time()
end)

mp.observe_property("time-pos", "number", function(_, pos)
  if pos and pos > state.max_pos then
    state.max_pos = pos
  end
end)

mp.add_periodic_timer(5, accumulate)
mp.register_event("end-file", function() flush_session(false) end)
mp.register_event("shutdown", function() flush_session(false) end)
mp.add_key_binding("Ctrl+Shift+L", "immersionlog-flush", function() flush_session(true) end)
