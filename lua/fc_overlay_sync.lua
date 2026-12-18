-- Career Deck v3.1 - Live Editor bridge
-- Writes overlay_live.tsv (players, clubs, loans, season stats, fixtures, league tables)
-- and runs the commands queued by the Mobile app (overlay_commands.tsv).
require 'imports/career_mode/enums'
require 'imports/career_mode/helpers'
require 'imports/other/helpers' -- GetCurrentDate()

local ok_fce, FCEDataManager = pcall(require, 'imports/career_mode/FCEDataManager')
local ok_pcm, FCEPlayerContractManager = pcall(require, 'imports/career_mode/FCEPlayerContractManager')

local OUT_DIR = "C:\\FC 27 Live Editor"
local OUT_FILE = OUT_DIR .. "\\overlay_live.tsv"
local TMP_FILE = OUT_DIR .. "\\overlay_live.tsv.tmp"
local BAK_FILE = OUT_DIR .. "\\overlay_live.tsv.bak"
local CMD_FILE = OUT_DIR .. "\\overlay_commands.tsv"
local CMD_WORK = OUT_DIR .. "\\overlay_commands.run"
local CMD_LOG = OUT_DIR .. "\\overlay_commands_log.tsv"
local FORMAT_VERSION = 5 -- 5 = + TP form/injury/cards, F stage name, SET_LINEUP; 2 = gender + LN loans + S stats, 3 = + ST tables / F fixtures, 4 = + line-up (TP/FM/TS), match time, comp id
local last_sync_clock = -10

local function clean_str(s)
    if s == nil then return "" end
    s = tostring(s)
    return (s:gsub("[\t\r\n]", " "))
end

local function cmd_log(action, pid, ok, msg)
    pcall(function()
        local lf = io.open(CMD_LOG, "a")
        if not lf then return end
        lf:write(string.format("%s\t%s\t%d\t%s\t%s\n", os.date("%Y-%m-%d %H:%M:%S"), action, pid or 0,
            ok and "OK" or "SKIP", clean_str(msg or "")))
        lf:close()
    end)
end

-- Calls fn(table, db_index, table_name) for every loaded table with one of the given names
-- (career data lives in a later database than the base squad file).
local function for_each_table(names, fn)
    local TABLE = require 'imports/t3db/table'
    LE.db:LoadMeta()
    local db = LE.db:GetDBFromService()
    local guard_db = 0
    while db > 0 and guard_db < 64 do
        local db_tbl = LE.db:GetTableFromDB(db)
        local guard_tbl = 0
        while db_tbl > 0 and guard_tbl < 4096 do
            local tname = LE.db:GetT3DBTableName(db_tbl)
            if names[tname] then
                local t = TABLE:new()
                t:Load(db_tbl, LE.db.meta)
                fn(t, guard_db, tname)
            end
            db_tbl = LE.db:GetNextTable(db_tbl)
            guard_tbl = guard_tbl + 1
        end
        db = LE.db:GetNextDB(db)
        guard_db = guard_db + 1
    end
end

local function parse_ids(s)
    local out = {}
    for tok in string.gmatch(s or "", "([^,]+)") do
        local v = tonumber(tok)
        if v and v > 0 then out[#out + 1] = math.floor(v) end
    end
    return out
end

-- Line-up write-back (Team Management): starters get the position id of their formation slot,
-- subs 28, everyone else 29; the default and the matching saved teamsheet get the same order.
local function apply_lineup(user_tid, sheet_name, xi, subs)
    if #xi ~= 11 then return false, "need 11 starters" end
    local squad, seen = {}, {}
    local cur_pos = {}
    for_each_table({ teamplayerlinks = true }, function(t)
        local rec = t:GetFirstRecord()
        while rec > 0 do
            if t:GetRecordFieldValue(rec, "teamid") == user_tid then
                local pid = t:GetRecordFieldValue(rec, "playerid")
                squad[pid] = true
                cur_pos[pid] = t:GetRecordFieldValue(rec, "position")
            end
            rec = t:GetNextValidRecord()
        end
    end)
    for _, pid in ipairs(xi) do
        if not squad[pid] or seen[pid] then return false, "bad starter " .. pid end
        seen[pid] = true
    end
    if #subs > 12 then return false, "too many subs" end
    for _, pid in ipairs(subs) do
        if not squad[pid] or seen[pid] then return false, "bad sub " .. pid end
        seen[pid] = true
    end
    -- Current formation: the club's formation row whose positions match today's starters
    local cur_count = {}
    for pid, p in pairs(cur_pos) do if p and p < 28 then cur_count[p] = (cur_count[p] or 0) + 1 end end
    local slots = nil
    for_each_table({ formations = true }, function(t)
        local rec = t:GetFirstRecord()
        while rec > 0 do
            if t:GetRecordFieldValue(rec, "teamid") == user_tid then
                local s, cnt = {}, {}
                for k = 0, 10 do
                    s[k + 1] = t:GetRecordFieldValue(rec, "position" .. k)
                    cnt[s[k + 1]] = (cnt[s[k + 1]] or 0) + 1
                end
                local same = true
                for p, n in pairs(cnt) do if cur_count[p] ~= n then same = false end end
                if same or not slots then slots = s end
            end
            rec = t:GetNextValidRecord()
        end
    end)
    if not slots then return false, "formation not found" end
    local new_pos = {}
    for pid, _ in pairs(squad) do new_pos[pid] = 29 end
    for i, pid in ipairs(xi) do new_pos[pid] = slots[i] end
    for _, pid in ipairs(subs) do new_pos[pid] = 28 end
    for_each_table({ teamplayerlinks = true }, function(t)
        local rec = t:GetFirstRecord()
        while rec > 0 do
            if t:GetRecordFieldValue(rec, "teamid") == user_tid then
                local pid = t:GetRecordFieldValue(rec, "playerid")
                if new_pos[pid] and t:GetRecordFieldValue(rec, "position") ~= new_pos[pid] then
                    t:SetRecordFieldValue(rec, "position", new_pos[pid])
                end
            end
            rec = t:GetNextValidRecord()
        end
    end)
    -- Teamsheet order: starters, subs, then reserves
    local order = {}
    for _, pid in ipairs(xi) do order[#order + 1] = pid end
    for _, pid in ipairs(subs) do order[#order + 1] = pid end
    for pid, _ in pairs(squad) do if not seen[pid] then order[#order + 1] = pid end end
    local old_xi = {}
    for pid, p in pairs(cur_pos) do if p and p < 28 then old_xi[pid] = true end end
    local sheets = 0
    for_each_table({ default_teamsheets = true, cm_teamsheets = true }, function(t, _, tname)
        local rec = t:GetFirstRecord()
        while rec > 0 do
            if t:GetRecordFieldValue(rec, "teamid") == user_tid then
                local match = (tname == "default_teamsheets")
                if not match then
                    local okn, nm = pcall(function() return t:GetRecordFieldValue(rec, "teamsheetname") end)
                    if sheet_name and sheet_name ~= "" and sheet_name ~= "-" then
                        match = okn and nm == sheet_name
                    else
                        match = true
                        for k = 0, 10 do
                            if not old_xi[t:GetRecordFieldValue(rec, "playerid" .. k)] then match = false break end
                        end
                    end
                end
                if match then
                    for k = 0, 51 do
                        t:SetRecordFieldValue(rec, "playerid" .. k, order[k + 1] or -1)
                    end
                    sheets = sheets + 1
                end
            end
            rec = t:GetNextValidRecord()
        end
    end)
    return true, "starters set, sheets updated: " .. sheets
end

-- One-off memory survey for fitness / morale / form (no read API exists for them).
-- Writes overlay_status_debug.tsv; only runs on a DISCOVER_STATUS command.
local function discover_status(user_tid)
    local user = {}
    for_each_table({ teamplayerlinks = true }, function(t)
        local rec = t:GetFirstRecord()
        while rec > 0 do
            if t:GetRecordFieldValue(rec, "teamid") == user_tid then user[t:GetRecordFieldValue(rec, "playerid")] = true end
            rec = t:GetNextValidRecord()
        end
    end)
    local function u32(b, i) return (b[i] or 0) + (b[i + 1] or 0) * 256 + (b[i + 2] or 0) * 65536 + (b[i + 3] or 0) * 16777216 end
    local function u64(b, i) return u32(b, i) + u32(b, i + 4) * 4294967296 end
    local df = io.open(OUT_DIR .. "\\overlay_status_debug.tsv", "w")
    if not df then return false, "cannot write" end
    local managers = {
        { "fitness", ENUM_FCEGameModesFCECareerModeFitnessManager },
        { "morale", ENUM_FCEGameModesFCECareerModePlayerMoraleManager },
        { "form", ENUM_FCEGameModesFCECareerModePlayerFormManager },
        { "status", ENUM_FCEGameModesFCECareerModePlayerStatusManager }
    }
    for _, m in ipairs(managers) do
        local addr = GetManagerObjByTypeId(m[2]) or 0
        df:write(string.format("#MGR\t%s\t%d\n", m[1], addr))
        if addr > 0x10000 then
            local head = MEMORY:ReadBytes(addr, 0x400) or {}
            for off = 0, 0x3F0, 8 do
                local p, q = u64(head, off + 1), u64(head, off + 9)
                if p > 0x10000 and q > p and (q - p) <= 0x400000 and p % 8 == 0 and math.abs(p - addr) < 0x400000000 then
                    local size = math.min(q - p, 0x40000)
                    local okb, blk = pcall(MEMORY.ReadBytes, MEMORY, p, size)
                    if okb and type(blk) == "table" then
                        local hits = {}
                        for i = 1, size - 3, 4 do
                            if user[u32(blk, i)] then hits[#hits + 1] = i end
                        end
                        if #hits >= 5 then
                            df:write(string.format("#VEC\t%s\t0x%X\t%d\thits\t%d\n", m[1], off, q - p, #hits))
                            for h = 1, math.min(#hits, 60) do
                                local i = hits[h]
                                local vals = {}
                                for k = -4, 23 do
                                    local j = i + k * 4
                                    vals[#vals + 1] = (j >= 1 and j + 3 <= size) and tostring(u32(blk, j)) or "x"
                                end
                                df:write(string.format("%s\t0x%X\t%d\t%d\t%s\n", m[1], off, u32(blk, i), i - 1, table.concat(vals, "\t")))
                            end
                        end
                    end
                end
            end
        end
    end
    df:close()
    return true, "dumped"
end

-- Mobile write-back. Only uses Live Editor's career functions (no raw table edits),
-- and only touches players of the user's own club.
local function execute_mobile_commands()
    if not IsInCM() then return false end
    -- Take the queue atomically so the PC app can keep appending to a fresh file
    os.remove(CMD_WORK)
    if not os.rename(CMD_FILE, CMD_WORK) then return false end
    local f = io.open(CMD_WORK, "r")
    if not f then return false end
    local lines = {}
    for line in f:lines() do
        if line ~= "" then lines[#lines + 1] = line end
    end
    f:close()
    os.remove(CMD_WORK)
    if #lines == 0 then return false end

    local user_tid = GetUserTeamID() or 0
    local cur = GetCurrentDate()
    local cur_year = cur and cur.year or 0

    for _, line in ipairs(lines) do
        local parts = {}
        for tok in string.gmatch(line, "([^\t]+)") do parts[#parts + 1] = tok end
        local action = parts[1] or ""
        local pid = tonumber(parts[2]) or 0
        local okc, err = pcall(function()
            if action == "SET_LINEUP" and user_tid > 0 then
                -- SET_LINEUP <sheet name|-> <11 starter ids> <sub ids>
                local okl, msg = apply_lineup(user_tid, parts[2], parse_ids(parts[3]), parse_ids(parts[4]))
                cmd_log(action, 0, okl, msg)
            elseif action == "DISCOVER_STATUS" and user_tid > 0 then
                local okd, msg = discover_status(user_tid)
                cmd_log(action, 0, okd, msg)
            elseif pid <= 0 or user_tid <= 0 then
                cmd_log(action, pid, false, "invalid player/team")
            elseif action == "EXTEND_CONTRACT" then
                local years = math.max(1, math.min(5, tonumber(parts[3]) or 2))
                if GetTeamIdFromPlayerId(pid) ~= user_tid then
                    cmd_log(action, pid, false, "not in user club")
                    return
                end
                local players_t = LE.db:GetTable("players")
                local rec = players_t:GetFirstRecord()
                while rec > 0 do
                    if players_t:GetRecordFieldValue(rec, "playerid") == pid then
                        local until_y = players_t:GetRecordFieldValue(rec, "contractvaliduntil") or cur_year
                        local new_y = math.min(math.max(until_y, cur_year) + years, cur_year + 5)
                        local months = math.max(12, (new_y - cur_year) * 12)
                        if ok_pcm and FCEPlayerContractManager then
                            FCEPlayerContractManager:new():SetContractLength(pid, months)
                        end
                        players_t:SetRecordFieldValue(rec, "contractvaliduntil", new_y)
                        cmd_log(action, pid, true, "until " .. new_y)
                        return
                    end
                    rec = players_t:GetNextValidRecord()
                end
                cmd_log(action, pid, false, "player not found")
            elseif action == "RECALL_LOAN" then
                if not IsPlayerLoanedOut(pid) then
                    cmd_log(action, pid, false, "not on loan")
                    return
                end
                TerminateLoan(pid)
                cmd_log(action, pid, true, "loan terminated")
            elseif action == "TRANSFER" then
                local from_tid = GetTeamIdFromPlayerId(pid) or 0
                if from_tid == user_tid then
                    cmd_log(action, pid, false, "already in user club")
                    return
                end
                if IsPlayerPresigned(pid) then DeletePresignedContract(pid) end
                if IsPlayerLoanedOut(pid) then TerminateLoan(pid) end
                local wage = 0
                if ok_pcm and FCEPlayerContractManager then
                    wage = FCEPlayerContractManager:new():GetWage(pid) or 0
                end
                if wage <= 0 then wage = 5000 end
                TransferPlayer(pid, user_tid, 0, wage, 36)
                cmd_log(action, pid, true, "from team " .. from_tid .. ", wage " .. wage)
            else
                -- SET_XI is not supported: the match line-up lives in the game's team sheet,
                -- editing teamplayerlinks.position does not change it and can corrupt the squad.
                cmd_log(action, pid, false, "unsupported")
            end
        end)
        if not okc then cmd_log(action, pid, false, "error: " .. tostring(err)) end
    end
    return true
end

local function sync_overlay_db(force)
    if not IsInCM() then return end
    local ran_cmd = false
    local okc, cerr = pcall(function() ran_cmd = execute_mobile_commands() end)
    if not okc then LOGGER:LogError("fc_overlay_sync commands: " .. tostring(cerr)) end
    local now = os.clock()
    if not force and not ran_cmd and (now - last_sync_clock) < 2.0 then return end
    last_sync_clock = now

    local f = nil
    local ok, err = pcall(function()
        f = io.open(TMP_FILE, "w")
        if not f then return end
        local function W(str)
            local r, e = f:write(str)
            if not r then error("write failed: " .. tostring(e)) end
        end

        local user_tid = GetUserTeamID() or 0
        local user_tname = clean_str(GetTeamName(user_tid) or "")
        local cur_date = GetCurrentDate()
        local date_str = ""
        if cur_date then
            date_str = string.format("%02d/%02d/%04d", cur_date.day or 1, cur_date.month or 1, cur_date.year or 2026)
        end
        W(string.format("#META\t%d\t%s\t%s\t%d\n", user_tid, user_tname, date_str, FORMAT_VERSION))
        -- user club transfer budget (Live Editor API)
        local budget, budget_api = nil, nil
        local budget_errors = {}
        for _, api in ipairs({"GetUserTransferBudget", "GetTransferBudget"}) do
            local fn = _G[api]
            if type(fn) == "function" then
                local okb, value = pcall(fn)
                if okb and type(value) == "number" and value == value and value >= 0 and value <= 2000000000 then
                    budget, budget_api = math.floor(value), api
                    break
                end
                budget_errors[#budget_errors + 1] = api .. ": " .. tostring(value)
            else
                budget_errors[#budget_errors + 1] = api .. ": missing"
            end
        end
        if budget ~= nil then
            W(string.format("BG\t%d\n", budget))
            W(string.format("BG_META\t%s\t%d\n", budget_api, os.time() * 1000))
        else
            LOGGER:LogError("Career Deck budget unavailable: " .. table.concat(budget_errors, "; "))
        end

        -- 1. Leagues
        local leagues_t = LE.db:GetTable("leagues")
        if leagues_t then
            local rec = leagues_t:GetFirstRecord()
            while rec > 0 do
                local lid = leagues_t:GetRecordFieldValue(rec, "leagueid") or 0
                local lname = clean_str(leagues_t:GetRecordFieldValue(rec, "leaguename") or ("League " .. lid))
                W(string.format("L\t%d\t%s\n", lid, lname))
                rec = leagues_t:GetNextValidRecord()
            end
        end

        -- 2. League-Team Links
        local team_league = {}
        local ltl_t = LE.db:GetTable("leagueteamlinks")
        if ltl_t then
            local rec = ltl_t:GetFirstRecord()
            while rec > 0 do
                local tid = ltl_t:GetRecordFieldValue(rec, "teamid") or 0
                local lid = ltl_t:GetRecordFieldValue(rec, "leagueid") or 0
                local pos = ltl_t:GetRecordFieldValue(rec, "currenttableposition") or 0
                if tid > 0 then
                    team_league[tid] = { lid = lid, pos = pos }
                end
                rec = ltl_t:GetNextValidRecord()
            end
        end

        -- 3. Teams
        local team_exists = {}
        local teams_t = LE.db:GetTable("teams")
        if teams_t then
            local rec = teams_t:GetFirstRecord()
            while rec > 0 do
                local tid = teams_t:GetRecordFieldValue(rec, "teamid") or 0
                if tid > 0 then team_exists[tid] = true end
                local tname = clean_str(teams_t:GetRecordFieldValue(rec, "teamname") or ("Team " .. tid))
                local tl = team_league[tid]
                local lid = tl and tl.lid or 0
                local tpos = tl and tl.pos or 0
                W(string.format("T\t%d\t%s\t%d\t%d\n", tid, tname, lid, tpos))
                rec = teams_t:GetNextValidRecord()
            end
        end

        -- 3b. Loans, part 1: every "playerloans" table in every loaded database
        -- (LE.db:GetTable only returns the first one = the stale base squad table).
        local db_loans = {}
        local lineup_rows = {} -- formations / teamsheets rows of the user's club, from every database
        do
            local TABLE = require 'imports/t3db/table'
            LE.db:LoadMeta()
            local db = LE.db:GetDBFromService()
            local guard_db = 0
            while db > 0 and guard_db < 64 do
                local db_tbl = LE.db:GetTableFromDB(db)
                local guard_tbl = 0
                while db_tbl > 0 and guard_tbl < 4096 do
                    local tname = LE.db:GetT3DBTableName(db_tbl)
                    if tname == "formations" or tname == "default_teamsheets" or tname == "cm_teamsheets" then
                        pcall(function()
                            local t = TABLE:new()
                            t:Load(db_tbl, LE.db.meta)
                            local rec = t:GetFirstRecord()
                            while rec > 0 do
                                if (t:GetRecordFieldValue(rec, "teamid") or 0) == user_tid then
                                    local cols = {}
                                    if tname == "formations" then
                                        cols[#cols + 1] = tostring(t:GetRecordFieldValue(rec, "formationid") or 0)
                                        cols[#cols + 1] = clean_str(t:GetRecordFieldValue(rec, "formationname") or "")
                                        for k = 0, 10 do
                                            cols[#cols + 1] = string.format("%d:%.4f:%.4f",
                                                t:GetRecordFieldValue(rec, "position" .. k) or -1,
                                                t:GetRecordFieldValue(rec, "offset" .. k .. "x") or -1,
                                                t:GetRecordFieldValue(rec, "offset" .. k .. "y") or -1)
                                        end
                                    else
                                        cols[#cols + 1] = tname
                                        local okf, v = pcall(function() return t:GetRecordFieldValue(rec, "sourceformationid") end)
                                        cols[#cols + 1] = tostring(okf and v or -1)
                                        local okn, nm = pcall(function() return t:GetRecordFieldValue(rec, "teamsheetname") end)
                                        cols[#cols + 1] = clean_str(okn and nm or "")
                                        for k = 0, 51 do
                                            cols[#cols + 1] = tostring(t:GetRecordFieldValue(rec, "playerid" .. k) or -1)
                                        end
                                    end
                                    lineup_rows[#lineup_rows + 1] = string.format("%s\t%d\t%s\n",
                                        tname == "formations" and "FM" or "TS", guard_db, table.concat(cols, "\t"))
                                end
                                rec = t:GetNextValidRecord()
                            end
                        end)
                    end
                    if tname == "playerloans" then
                        local t = TABLE:new()
                        t:Load(db_tbl, LE.db.meta)
                        local rec = t:GetFirstRecord()
                        while rec > 0 do
                            local pid = t:GetRecordFieldValue(rec, "playerid") or 0
                            if pid > 0 then
                                db_loans[pid] = {
                                    from = t:GetRecordFieldValue(rec, "teamidloanedfrom") or 0,
                                    ends = t:GetRecordFieldValue(rec, "loandateend") or 0,
                                    buy = t:GetRecordFieldValue(rec, "isloantobuy") or 0
                                }
                            end
                            rec = t:GetNextValidRecord()
                        end
                    end
                    db_tbl = LE.db:GetNextTable(db_tbl)
                    guard_tbl = guard_tbl + 1
                end
                db = LE.db:GetNextDB(db)
                guard_db = guard_db + 1
            end
        end

        -- 3c. Loans, part 2: Career Mode LoansManager (in-memory, 0x20 bytes per loan, playerid at +0).
        -- Raw dwords are read here; field meaning is decoded after teamplayerlinks are known.
        local mem_loans = {}
        local mem_ok, mem_err = pcall(function()
            local loans_mgr = GetManagerObjByTypeId(ENUM_FCEGameModesFCECareerModeLoansManager)
            if not loans_mgr or loans_mgr == 0 then return end
            local cur = MEMORY:ReadPointer(loans_mgr + 0x40)
            local last = MEMORY:ReadPointer(loans_mgr + 0x48)
            local guard = 0
            while cur < last and guard < 5000 do
                local pid = MEMORY:ReadInt(cur + 0x0)
                if pid and pid > 0 then
                    local d = {}
                    for k = 1, 7 do d[k] = MEMORY:ReadInt(cur + 4 * k) or 0 end
                    mem_loans[#mem_loans + 1] = { pid = pid, d = d }
                end
                cur = cur + 0x20
                guard = guard + 1
            end
        end)
        if not mem_ok then
            -- Abort this sync (keeps the previous file) instead of writing an incomplete loan list
            error("LoansManager read failed: " .. tostring(mem_err))
        end

        -- 4. Team-Player Links (club + jersey + stats)
        local tpl_map = {}
        local user_slots = {} -- playerid -> line-up slot in the user's club (0-10 = starting XI, 28 = sub, 29 = reserve)
        local tpl_t = LE.db:GetTable("teamplayerlinks")
        if tpl_t then
            local rec = tpl_t:GetFirstRecord()
            while rec > 0 do
                local pid = tpl_t:GetRecordFieldValue(rec, "playerid") or 0
                local tid = tpl_t:GetRecordFieldValue(rec, "teamid") or 0
                if pid > 0 and tid > 0 then
                    local jn = tpl_t:GetRecordFieldValue(rec, "jerseynumber") or 0
                    local gl = tpl_t:GetRecordFieldValue(rec, "leaguegoals") or 0
                    local ap = tpl_t:GetRecordFieldValue(rec, "leagueappearances") or 0
                    local fm = tpl_t:GetRecordFieldValue(rec, "form") or 0
                    if tid == user_tid then
                        user_slots[pid] = {
                            pos = tpl_t:GetRecordFieldValue(rec, "position") or -1,
                            form = fm,
                            injury = tpl_t:GetRecordFieldValue(rec, "injury") or 0,
                            yellows = tpl_t:GetRecordFieldValue(rec, "yellows") or 0,
                            reds = tpl_t:GetRecordFieldValue(rec, "reds") or 0
                        }
                    end
                    local tl = team_league[tid]
                    local is_intl = (tl and (tl.lid == 78 or tl.lid == 2136))
                    local prev = tpl_map[pid]
                    if not prev or (prev.is_intl and not is_intl) then
                        tpl_map[pid] = { tid = tid, jn = jn, gl = gl, ap = ap, fm = fm, is_intl = is_intl }
                    end
                end
                rec = tpl_t:GetNextValidRecord()
            end
        end

        -- 4a. Line-up of the user's club:
        -- TP <playerid> <slot>; FM <db> <formationid> <name> <pos:x:y>*11; TS <db> <table> <formationid> <name> <playerid0..51>
        for pid, u in pairs(user_slots) do
            W(string.format("TP\t%d\t%d\t%d\t%d\t%d\t%d\n", pid, u.pos, u.form, u.injury, u.yellows, u.reds))
        end
        for _, line in ipairs(lineup_rows) do W(line) end

        -- 4b. Write loans.
        local today = nil
        if cur_date then
            local okd, v = pcall(function() return cur_date:ToGregorianDays() end)
            if okd and type(v) == "number" and v > 100000 then today = v end
        end
        -- End date is stored as three consecutive ints: day, month, year
        local function dmy_at(d, k)
            local dd, mm, yy = d[k], d[k + 1], d[k + 2]
            if dd and mm and yy and dd >= 1 and dd <= 31 and mm >= 1 and mm <= 12 and yy >= 2000 and yy <= 2100 then
                return dd, mm, yy
            end
            return nil
        end
        local function dmy_to_days(dd, mm, yy)
            local dt = DATE:new()
            dt.day, dt.month, dt.year = dd, mm, yy
            return dt:ToGregorianDays()
        end
        -- Find which dword holds the parent club and which holds the end date:
        -- parent = a real teamid that differs from the club the player is linked to now.
        local n = #mem_loans
        local best_team, best_team_score, best_date, best_date_score = nil, 0, nil, 0
        for k = 1, 7 do
            local st, sd = 0, 0
            for _, e in ipairs(mem_loans) do
                local v = e.d[k]
                local now_tid = tpl_map[e.pid] and tpl_map[e.pid].tid or 0
                if team_exists[v] and v ~= now_tid then st = st + 1 end
                if k <= 5 and dmy_at(e.d, k) then sd = sd + 1 end
            end
            if st > best_team_score then best_team, best_team_score = k, st end
            if sd > best_date_score then best_date, best_date_score = k, sd end
        end
        if n == 0 or best_team_score * 2 < n then best_team = nil end
        if n == 0 or best_date_score * 2 < n then best_date = nil end

        -- Debug dump for verifying the decoded layout (best effort, never fails the sync)
        pcall(function()
            local df = io.open(OUT_DIR .. "\\overlay_loans_debug.tsv", "w")
            if not df then return end
            df:write(string.format("#today\t%s\tentries\t%d\tteam_off\t%s\t%d\tdate_off\t%s\t%d\n",
                tostring(today), n, tostring(best_team), best_team_score, tostring(best_date), best_date_score))
            for _, e in ipairs(mem_loans) do
                local now_tid = tpl_map[e.pid] and tpl_map[e.pid].tid or 0
                df:write(string.format("%d\t%d\t%d\t%d\t%d\t%d\t%d\t%d\t%d\n", e.pid, now_tid,
                    e.d[1], e.d[2], e.d[3], e.d[4], e.d[5], e.d[6], e.d[7]))
            end
            df:close()
        end)

        local written = {}
        for _, e in ipairs(mem_loans) do
            if not written[e.pid] then
                local from = best_team and e.d[best_team] or -1
                local ends = -1
                if best_date then
                    local dd, mm, yy = dmy_at(e.d, best_date)
                    if dd then ends = dmy_to_days(dd, mm, yy) end
                end
                local dbl = db_loans[e.pid]
                if dbl and dbl.from > 0 and (from <= 0) then from = dbl.from end
                if dbl and dbl.ends > 0 and (ends <= 0) then ends = dbl.ends end
                local buy = dbl and dbl.buy or -1
                W(string.format("LN\t%d\t%d\t%d\t%d\n", e.pid, from, ends, buy))
                written[e.pid] = true
            end
        end
        -- Database loans not in LoansManager: keep only those not expired yet
        for pid, l in pairs(db_loans) do
            if not written[pid] and (not today or l.ends <= 0 or l.ends >= today) then
                W(string.format("LN\t%d\t%d\t%d\t%d\n", pid, l.from, l.ends, l.buy))
                written[pid] = true
            end
        end

        -- 4c. Season stats per player, club and competition (what the in-game player profile shows):
        -- S <playerid> <teamid> <compobjid> <compname> <app> <goals> <assists> <avg*10 sum> <yellow> <red> <clean_sheets>
        local stats_ok, stats = pcall(GetPlayersStats)
        if stats_ok and type(stats) == "table" then
            for i = 1, #stats do
                local st = stats[i]
                local pid = st.playerid or 0
                local app = st.app or 0
                if pid > 0 and pid < 4294967295 and app > 0 then
                    W(string.format("S\t%d\t%d\t%d\t%s\t%d\t%d\t%d\t%d\t%d\t%d\t%d\n",
                        pid, st.teamid or 0, st.compobjid or 0, clean_str(st.compname or ""), app,
                        st.goals or 0, st.assists or 0, st.avg or 0, st.yellow or 0, st.red or 0, st.clean_sheets or 0))
                end
            end
        else
            LOGGER:LogError("fc_overlay_sync: GetPlayersStats failed: " .. tostring(stats))
        end

        -- 4d. Fixtures and league tables of the user's competitions (FCEDataManager, in memory).
        -- F  <compname> <home id> <home name> <away id> <away name> <home score|-1> <away score|-1> <yyyymmdd> <stage id> <hhmm> <comp id>
        -- ST <stage id> <compname> <teamid> <teamname> <played> <w> <d> <l> <gf> <ga> <pts> <comp id>
        if ok_fce and FCEDataManager then
            local fx_ok, fx_err = pcall(function()
                local data_mgr = FCEDataManager:new()
                local all_standings = data_mgr:GetValidStandings() or {}
                local user_stages = {}
                for i = 1, #all_standings do
                    local s = all_standings[i]
                    if s.mTeamId == user_tid then user_stages[s.mCompObjId] = true end
                end
                -- Only real tables (league stages), not knockout ties like the Super Cup
                local stage_ok = {}
                for stage_id, _ in pairs(user_stages) do
                    local is_league = true
                    pcall(function()
                        local obj = data_mgr:GetCompObject(stage_id)
                        local stage = data_mgr:GetCompObjectWithType(obj, 4)
                        if stage and stage.mDisplayName and stage.mDisplayName ~= "" then
                            is_league = (stage.mDisplayName == "FCE_League_Stage")
                        end
                    end)
                    stage_ok[stage_id] = is_league
                end
                -- Stage object id -> competition object id + name (a league stage id alone gives "COBJxxxx")
                local comp_cache = {}
                local function comp_of(stage_id)
                    local c = comp_cache[stage_id]
                    if c then return c.id, c.name, c.stage end
                    local cid = stage_id
                    pcall(function()
                        local obj = data_mgr:GetCompObject(stage_id)
                        local comp = data_mgr:GetCompObjectWithType(obj, 3)
                        if comp and comp.mId and comp.mId > 0 then cid = comp.mId end
                    end)
                    local name = ""
                    local stage_name = ""
                    pcall(function()
                        local st = data_mgr:GetCompObjectWithType(data_mgr:GetCompObject(stage_id), 4)
                        stage_name = clean_str(st and st.mDisplayName or "")
                    end)
                    for _, id in ipairs({ cid, stage_id }) do
                        local okn, nm = pcall(GetCompetitionNameByObjID, id)
                        nm = okn and clean_str(nm or "") or ""
                        if nm ~= "" and not nm:match("^COBJ") then
                            name = nm
                            break
                        end
                    end
                    comp_cache[stage_id] = { id = cid, name = name, stage = stage_name }
                    return cid, name, stage_name
                end
                for i = 1, #all_standings do
                    local s = all_standings[i]
                    if stage_ok[s.mCompObjId] then
                        local w = (s.mHomeWins or 0) + (s.mAwayWins or 0)
                        local d = (s.mHomeDraws or 0) + (s.mAwayDraws or 0)
                        local l = (s.mHomeLosses or 0) + (s.mAwayLosses or 0)
                        local gf = (s.mHomeGoalsFor or 0) + (s.mAwayGoalsFor or 0)
                        local ga = (s.mHomeGoalsAgainst or 0) + (s.mAwayGoalsAgainst or 0)
                        local cid, cname = comp_of(s.mCompObjId)
                        W(string.format("ST\t%d\t%s\t%d\t%s\t%d\t%d\t%d\t%d\t%d\t%d\t%d\t%d\n",
                            s.mCompObjId, cname, s.mTeamId, clean_str(GetTeamName(s.mTeamId) or ""),
                            w + d + l, w, d, l, gf, ga, s.mPoints or 0, cid))
                    end
                end

                local fixtures = data_mgr:GetValidFixtures() or {}
                for i = 1, #fixtures do
                    local fx = fixtures[i]
                    local hs = data_mgr:GetStandingsByIndex(fx.mHomeStandingId)
                    local as = data_mgr:GetStandingsByIndex(fx.mAwayStandingId)
                    local htid = hs and hs.mTeamId or 0
                    local atid = as and as.mTeamId or 0
                    if htid == user_tid or atid == user_tid then
                        local played = fx.mGameCompletion == true
                        local cid, cname, sname = comp_of(fx.mCompObjId or 0)
                        W(string.format("F\t%s\t%d\t%s\t%d\t%s\t%d\t%d\t%d\t%d\t%d\t%d\t%s\n",
                            cname, htid, clean_str(GetTeamName(htid) or ""),
                            atid, clean_str(GetTeamName(atid) or ""),
                            played and (fx.mHomeScore or 0) or -1, played and (fx.mAwayScore or 0) or -1,
                            fx.mDate or 0, fx.mCompObjId or 0, fx.mTime or -1, cid, sname or ""))
                    end
                end
            end)
            if not fx_ok then LOGGER:LogError("fc_overlay_sync fixtures: " .. tostring(fx_err)) end
        end

        -- 5. Players
        local players_t = LE.db:GetTable("players")
        if players_t then
            local rec = players_t:GetFirstRecord()
            while rec > 0 do
                local pid = players_t:GetRecordFieldValue(rec, "playerid") or 0
                if pid > 0 then
                    local pname = clean_str(GetPlayerName(pid))
                    if pname == "" then pname = "Player #" .. pid end
                    local ovr = players_t:GetRecordFieldValue(rec, "overallrating") or 0
                    local pot = players_t:GetRecordFieldValue(rec, "potential") or ovr
                    local bd = players_t:GetRecordFieldValue(rec, "birthdate") or 0
                    local pos1 = players_t:GetRecordFieldValue(rec, "preferredposition1") or 14
                    local nat = players_t:GetRecordFieldValue(rec, "nationality") or 0
                    local sm = (players_t:GetRecordFieldValue(rec, "skillmoves") or 0) + 1
                    local wf = players_t:GetRecordFieldValue(rec, "weakfootabilitytypecode") or 3
                    local con = players_t:GetRecordFieldValue(rec, "contractvaliduntil") or 0
                    local tp = tpl_map[pid]
                    local tid = tp and tp.tid or 0
                    local jn = tp and tp.jn or 0
                    local gl = tp and tp.gl or 0
                    local ap = tp and tp.ap or 0
                    local gender = players_t:GetRecordFieldValue(rec, "gender") or 0
                    W(string.format("P\t%d\t%s\t%d\t%d\t%d\t%d\t%d\t%d\t%d\t%d\t%d\t%d\t%d\t%d\t%d\n",
                        pid, pname, tid, pos1, ovr, pot, bd, nat, sm, wf, con, jn, gl, ap, gender))
                end
                rec = players_t:GetNextValidRecord()
            end
        end

        local closed, cerr = f:close()
        f = nil
        if not closed then error("close failed: " .. tostring(cerr)) end

        -- Swap in the new file but keep the old one if the rename fails
        os.remove(BAK_FILE)
        local had_old = os.rename(OUT_FILE, BAK_FILE)
        local renamed, rerr = os.rename(TMP_FILE, OUT_FILE)
        if not renamed then
            if had_old then os.rename(BAK_FILE, OUT_FILE) end
            error("rename failed: " .. tostring(rerr))
        end
        if had_old then os.remove(BAK_FILE) end
    end)
    if not ok then
        if f then pcall(function() f:close() end) end
        os.remove(TMP_FILE)
        LOGGER:LogError("fc_overlay_sync error: " .. tostring(err))
    end
end

local EVENT_NAME = "post__CareerModeEvent"

-- Safe to re-run from the Live Editor Lua Engine: remove the handler a previous
-- run of this script registered, so the sync never runs twice.
local function handler_ids()
    local ids = {}
    local ok, list = pcall(GetEventHandlers, EVENT_NAME)
    if ok and type(list) == "table" then
        for _, h in ipairs(list) do
            if type(h) == "table" and h.id ~= nil then ids[tostring(h.id)] = h.id end
        end
    end
    return ids
end

if FC_OVERLAY_SYNC_HANDLER_ID ~= nil then
    pcall(RemoveEventHandler, EVENT_NAME, FC_OVERLAY_SYNC_HANDLER_ID)
    FC_OVERLAY_SYNC_HANDLER_ID = nil
end

local before = handler_ids()
AddEventHandler(EVENT_NAME, function(events_manager, event_id, event)
    if (
        event_id == ENUM_CM_EVENT_MSG_DAY_PASSED or
        event_id == ENUM_CM_EVENT_MSG_ABOUT_TO_ENTER_PREMATCH or
        event_id == ENUM_CM_EVENT_MSG_POST_LOAD_PREPARE or
        event_id == ENUM_CM_EVENT_MSG_PREPARE_FOR_SAVE
    ) then
        sync_overlay_db()
    end
end)
for key, id in pairs(handler_ids()) do
    if before[key] == nil then FC_OVERLAY_SYNC_HANDLER_ID = id end
end

if IsInCM() then
    sync_overlay_db(true)
end
