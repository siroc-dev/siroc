package weblog

import (
	"fmt"
	"regexp"
	"strings"

	"github.com/siroc-dev/siroc/internal/rpc"
)

var (
	journalISORe = regexp.MustCompile(`^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:[.,]\d+)?(?:Z|[+-]\d{2}:?\d{2})?)\s+\S+\s+(\S+?)(?:\[\d+\])?:\s*(.*)$`)
	syslogRe     = regexp.MustCompile(`^([A-Z][a-z]{2}\s+\d{1,2}\s+\d{2}:\d{2}:\d{2})\s+\S+\s+(\S+?)(?:\[\d+\])?:\s*(.*)$`)
	stampSpaceRe = regexp.MustCompile(`^(\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}(?:[.,]\d+)?(?:Z|[+-]\d{2}:?\d{2})?)\s+(.*)$`)
	fail2banRe   = regexp.MustCompile(`^(\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2},\d+)\s+(\S+)\s+\[[^\]]+\]:\s+(\w+)\s+(.*)$`)
	mysqlRe      = regexp.MustCompile(`^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z?)\s+\d+\s+\[(\w+)\]\s+(.*)$`)
	redisRe      = regexp.MustCompile(`^\d+:\S+\s+(\d{1,2} [A-Z][a-z]{2} \d{4}(?: \d{2}:\d{2}:\d{2}(?:\.\d+)?)?)\s+([*#.\-])\s+(.*)$`)
	phpFpmRe     = regexp.MustCompile(`^\[(\d{2}-[A-Z][a-z]{2}-\d{4} \d{2}:\d{2}:\d{2})\]\s+(\w+):\s+(.*)$`)
	sshAccepted  = regexp.MustCompile(`Accepted (\S+) for (?:invalid user )?(\S+) from (\S+)`)
	sshFailed    = regexp.MustCompile(`Failed (\S+) for (invalid user )?(\S+) from (\S+)`)
	sshInvalid   = regexp.MustCompile(`Invalid user (\S+) from (\S+)`)
	sshSession   = regexp.MustCompile(`session (opened|closed) for user (\S+)`)
	sshMaxAuth   = regexp.MustCompile(`maximum authentication attempts exceeded for (?:invalid user )?(\S+) from (\S+)`)
	sshClosed    = regexp.MustCompile(`(?:Disconnected from|Connection closed by|Received disconnect from)(?: authenticating user (\S+)| user (\S+))? ?(\S+)`)
)

func ParseSystemLogEntries(id, kind, content string) []rpc.SiteLogEntry {
	content = strings.ReplaceAll(content, "\r\n", "\n")
	content = strings.ReplaceAll(content, "\r", "\n")
	if strings.TrimSpace(content) == "" {
		return nil
	}
	id = strings.TrimSpace(id)
	kind = strings.TrimSpace(kind)
	var entries []rpc.SiteLogEntry
	switch {
	case strings.HasSuffix(id, "-access") || strings.Contains(id, "access"):
		entries = parseAccess(content)
	case id == "waf-audit" || kind == "audit":
		entries = parseWAF(content)
	case id == "nginx-error":
		entries = parseNginxError(content)
	case id == "apache-error":
		entries = parseApacheError(content)
	case id == "ssh-login" || kind == "logins":
		entries = parseSSHLoginEntries(content)
		return capEntries(entries, true)
	case id == "ssh-last" || kind == "command":
		entries = parseLast(content)
		return capEntries(entries, false)
	case strings.HasPrefix(id, "php-fpm-"):
		entries = parsePHPFpm(content)
	default:
		entries = parseSyslogish(content)
	}
	return capEntries(entries, true)
}

func capEntries(entries []rpc.SiteLogEntry, newestFirst bool) []rpc.SiteLogEntry {
	if len(entries) > maxEntries {
		if newestFirst {
			entries = entries[len(entries)-maxEntries:]
		} else {
			entries = entries[:maxEntries]
		}
	}
	if newestFirst {
		reverseEntries(entries)
	}
	return entries
}

func parseSyslogish(content string) []rpc.SiteLogEntry {
	var entries []rpc.SiteLogEntry
	for _, line := range strings.Split(content, "\n") {
		line = strings.TrimRight(line, "\r")
		if strings.TrimSpace(line) == "" || strings.HasPrefix(line, "-- ") {
			continue
		}
		if e, ok := parseSystemLine(line); ok {
			entries = append(entries, e)
		}
	}
	return entries
}

func parseSystemLine(line string) (rpc.SiteLogEntry, bool) {
	if m := fail2banRe.FindStringSubmatch(line); m != nil {
		return rpc.SiteLogEntry{
			Time:    m[1],
			Env:     m[2],
			Level:   normalizeLevel(m[3]),
			Message: clipRunes(m[4], maxMessageRunes),
		}, true
	}
	if m := mysqlRe.FindStringSubmatch(line); m != nil {
		return rpc.SiteLogEntry{
			Time:    m[1],
			Level:   normalizeLevel(m[2]),
			Message: clipRunes(m[3], maxMessageRunes),
		}, true
	}
	if m := journalISORe.FindStringSubmatch(line); m != nil {
		return rpc.SiteLogEntry{
			Time:    m[1],
			Env:     m[2],
			Level:   inferLevel(m[3] + " " + m[2]),
			Message: clipRunes(m[3], maxMessageRunes),
		}, true
	}
	if m := syslogRe.FindStringSubmatch(line); m != nil {
		return rpc.SiteLogEntry{
			Time:    m[1],
			Env:     m[2],
			Level:   inferLevel(m[3] + " " + m[2]),
			Message: clipRunes(m[3], maxMessageRunes),
		}, true
	}
	if m := phpFpmRe.FindStringSubmatch(line); m != nil {
		return rpc.SiteLogEntry{
			Time:    m[1],
			Level:   normalizeLevel(m[2]),
			Message: clipRunes(m[3], maxMessageRunes),
		}, true
	}
	if m := redisRe.FindStringSubmatch(line); m != nil {
		return rpc.SiteLogEntry{
			Time:    m[1],
			Level:   redisMarkLevel(m[2]),
			Message: clipRunes(m[3], maxMessageRunes),
		}, true
	}
	if m := stampSpaceRe.FindStringSubmatch(line); m != nil {
		return rpc.SiteLogEntry{
			Time:    m[1],
			Level:   inferLevel(m[2]),
			Message: clipRunes(m[2], maxMessageRunes),
		}, true
	}
	return rpc.SiteLogEntry{Level: inferLevel(line), Message: clipRunes(line, maxMessageRunes)}, true
}

func parsePHPFpm(content string) []rpc.SiteLogEntry {
	var entries []rpc.SiteLogEntry
	for _, line := range strings.Split(content, "\n") {
		line = strings.TrimRight(line, "\r")
		if strings.TrimSpace(line) == "" {
			continue
		}
		if m := phpFpmRe.FindStringSubmatch(line); m != nil {
			entries = append(entries, rpc.SiteLogEntry{
				Time:    m[1],
				Level:   normalizeLevel(m[2]),
				Message: clipRunes(m[3], maxMessageRunes),
			})
			continue
		}
		if e, ok := parseSystemLine(line); ok {
			entries = append(entries, e)
		}
	}
	return entries
}

func parseSSHLoginEntries(content string) []rpc.SiteLogEntry {
	var entries []rpc.SiteLogEntry
	for _, line := range strings.Split(content, "\n") {
		line = strings.TrimRight(line, "\r")
		if !isSSHLoginLine(line) {
			continue
		}
		e, ok := parseSystemLine(line)
		if !ok {
			continue
		}
		if msg, level, user := formatSSHLogin(e.Message); msg != "" {
			e.Message = msg
			e.Level = level
			e.Env = user
		}
		entries = append(entries, e)
	}
	return entries
}

func isSSHLoginLine(line string) bool {
	low := strings.ToLower(line)
	if !strings.Contains(low, "sshd") {
		return false
	}
	switch {
	case strings.Contains(low, "accepted "),
		strings.Contains(low, "failed password"),
		strings.Contains(low, "failed publickey"),
		strings.Contains(low, "invalid user"),
		strings.Contains(low, "authentication failure"),
		strings.Contains(low, "maximum authentication attempts"),
		strings.Contains(low, "disconnected from"),
		strings.Contains(low, "connection closed by"),
		strings.Contains(low, "received disconnect"),
		strings.Contains(low, "session opened for user"),
		strings.Contains(low, "session closed for user"):
		return true
	default:
		return false
	}
}

// FilterSSHLogins keeps sshd login lines and drops sudo, cron, and other auth noise.
func FilterSSHLogins(content string) string {
	var kept []string
	for _, line := range strings.Split(content, "\n") {
		line = strings.TrimRight(line, "\r")
		if isSSHLoginLine(line) {
			kept = append(kept, line)
		}
	}
	return strings.Join(kept, "\n")
}

func sshUser(name string) string {
	name = strings.TrimSpace(name)
	if i := strings.IndexByte(name, '('); i > 0 {
		name = name[:i]
	}
	return name
}

func formatSSHLogin(msg string) (text, level, user string) {
	if m := sshAccepted.FindStringSubmatch(msg); m != nil {
		return fmt.Sprintf("accepted %s from %s", m[1], m[3]), "info", sshUser(m[2])
	}
	if m := sshFailed.FindStringSubmatch(msg); m != nil {
		user = sshUser(m[3])
		if strings.TrimSpace(m[2]) != "" {
			user = "invalid user " + user
		}
		return fmt.Sprintf("failed %s from %s", m[1], m[4]), "error", user
	}
	if m := sshMaxAuth.FindStringSubmatch(msg); m != nil {
		return fmt.Sprintf("too many attempts from %s", m[2]), "error", sshUser(m[1])
	}
	if m := sshInvalid.FindStringSubmatch(msg); m != nil {
		return fmt.Sprintf("invalid user from %s", m[2]), "error", sshUser(m[1])
	}
	if m := sshSession.FindStringSubmatch(msg); m != nil {
		return "session " + m[1], "info", sshUser(m[2])
	}
	if m := sshClosed.FindStringSubmatch(msg); m != nil {
		user = sshUser(m[1])
		if user == "" {
			user = sshUser(m[2])
		}
		level = "info"
		if strings.Contains(strings.ToLower(msg), "preauth") {
			level = "warning"
		}
		from := m[3]
		if from == "" || from == "port" {
			return "connection closed", level, user
		}
		return "connection closed from " + from, level, user
	}
	return "", "", ""
}

func parseLast(content string) []rpc.SiteLogEntry {
	var entries []rpc.SiteLogEntry
	for _, line := range strings.Split(content, "\n") {
		line = strings.TrimRight(line, "\r")
		if strings.TrimSpace(line) == "" || strings.HasPrefix(line, "wtmp begins") {
			continue
		}
		entries = append(entries, rpc.SiteLogEntry{
			Level:   inferLevel(line),
			Message: clipRunes(line, maxMessageRunes),
		})
	}
	return entries
}

func redisMarkLevel(mark string) string {
	switch mark {
	case "#":
		return "warning"
	case "-":
		return "error"
	case ".":
		return "debug"
	default:
		return "info"
	}
}

func inferLevel(s string) string {
	low := strings.ToLower(s)
	switch {
	case strings.Contains(low, "emerg"):
		return "emergency"
	case strings.Contains(low, "alert"):
		return "alert"
	case strings.Contains(low, "crit"):
		return "critical"
	case strings.Contains(low, "error"), strings.Contains(low, "fail"), strings.Contains(low, "denied"), strings.Contains(low, "fatal"), strings.Contains(low, "invalid user"), strings.Contains(low, "authentication failure"):
		return "error"
	case strings.Contains(low, "warn"):
		return "warning"
	case strings.Contains(low, "notice"):
		return "notice"
	case strings.Contains(low, "debug"), strings.Contains(low, "trace"):
		return "debug"
	default:
		return "info"
	}
}
