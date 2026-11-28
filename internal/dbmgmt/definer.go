package dbmgmt

import (
	"fmt"
	"strings"
)

const definerMark = "-- SIROC_END_7f3a"

// splitDefiner parses an information_schema DEFINER value, user@host.
func splitDefiner(raw string) (user, host string, ok bool) {
	raw = strings.TrimSpace(raw)
	raw = strings.Trim(raw, "`")
	i := strings.LastIndex(raw, "@")
	if i <= 0 || i >= len(raw)-1 {
		return "", "", false
	}
	user = strings.Trim(raw[:i], "`'\" ")
	host = strings.Trim(raw[i+1:], "`'\" ")
	if user == "" || host == "" || strings.ContainsAny(user, "\x00`'\\") || strings.ContainsAny(host, "\x00`'\\") {
		return "", "", false
	}
	return user, host, true
}

// preferDefinerHost picks an account that can own views after a host is removed.
// 127.0.0.1 is the TCP login apps use. localhost is the socket login.
func preferDefinerHost(hosts []string) string {
	set := map[string]struct{}{}
	var first, other string
	for _, host := range hosts {
		host = strings.TrimSpace(host)
		if host == "" {
			continue
		}
		if first == "" {
			first = host
		}
		set[host] = struct{}{}
		if host != "%" && other == "" {
			other = host
		}
	}
	for _, host := range []string{"127.0.0.1", "localhost"} {
		if _, ok := set[host]; ok {
			return host
		}
	}
	if other != "" {
		return other
	}
	return first
}

func retargetHost(user, host string, accounts map[string][]string, ignore map[string]map[string]bool) string {
	if hostLive(user, host, accounts, ignore) {
		return ""
	}
	var live []string
	for _, have := range accounts[user] {
		if hostLive(user, have, accounts, ignore) {
			live = append(live, have)
		}
	}
	return preferDefinerHost(live)
}

func hostLive(user, host string, accounts map[string][]string, ignore map[string]map[string]bool) bool {
	if hosts := ignore[user]; hosts != nil && hosts[host] {
		return false
	}
	for _, have := range accounts[user] {
		if strings.EqualFold(have, host) {
			return true
		}
	}
	return false
}

func quoteIdent(name string) (string, bool) {
	if name == "" || strings.ContainsAny(name, "\x00`'\\\n\r\t;") {
		return "", false
	}
	return "`" + name + "`", true
}

func quoteAccount(name string) (string, bool) {
	if name == "" || strings.ContainsAny(name, "\x00`'\\") {
		return "", false
	}
	return "`" + name + "`", true
}

func stripDefinerMarker(raw string) (string, bool) {
	raw = strings.TrimRight(raw, "\r\n")
	if !strings.HasSuffix(raw, definerMark) {
		return "", false
	}
	body := strings.TrimSuffix(raw, definerMark)
	body = strings.TrimSuffix(body, "\n")
	return strings.TrimRight(body, ";"), true
}

func viewReplaceSQL(db, name, user, host, security, definition string) (string, error) {
	dbQ, ok := quoteIdent(db)
	if !ok {
		return "", fmt.Errorf("invalid database name")
	}
	nameQ, ok := quoteIdent(name)
	if !ok {
		return "", fmt.Errorf("invalid view name")
	}
	userQ, ok := quoteAccount(user)
	if !ok {
		return "", fmt.Errorf("invalid definer user")
	}
	hostQ, ok := quoteAccount(host)
	if !ok {
		return "", fmt.Errorf("invalid definer host")
	}
	security = strings.ToUpper(strings.TrimSpace(security))
	if security != "INVOKER" {
		security = "DEFINER"
	}
	definition = strings.TrimSpace(strings.TrimRight(definition, ";"))
	if definition == "" {
		return "", fmt.Errorf("view %s has an empty definition", name)
	}
	return fmt.Sprintf("CREATE OR REPLACE DEFINER=%s@%s SQL SECURITY %s VIEW %s.%s AS %s", userQ, hostQ, security, dbQ, nameQ, definition), nil
}

func triggerReplaceSQL(db, name, user, host, timing, event, table, orientation, body string) (string, error) {
	dbQ, ok := quoteIdent(db)
	if !ok {
		return "", fmt.Errorf("invalid database name")
	}
	nameQ, ok := quoteIdent(name)
	if !ok {
		return "", fmt.Errorf("invalid trigger name")
	}
	tableQ, ok := quoteIdent(table)
	if !ok {
		return "", fmt.Errorf("invalid trigger table")
	}
	userQ, ok := quoteAccount(user)
	if !ok {
		return "", fmt.Errorf("invalid definer user")
	}
	hostQ, ok := quoteAccount(host)
	if !ok {
		return "", fmt.Errorf("invalid definer host")
	}
	timing = strings.ToUpper(strings.TrimSpace(timing))
	event = strings.ToUpper(strings.TrimSpace(event))
	switch timing {
	case "BEFORE", "AFTER":
	default:
		return "", fmt.Errorf("invalid trigger timing")
	}
	switch event {
	case "INSERT", "UPDATE", "DELETE":
	default:
		return "", fmt.Errorf("invalid trigger event")
	}
	each := "FOR EACH ROW"
	if strings.EqualFold(strings.TrimSpace(orientation), "STATEMENT") {
		each = "FOR EACH STATEMENT"
	}
	body = strings.TrimSpace(body)
	if body == "" {
		return "", fmt.Errorf("trigger %s has an empty body", name)
	}
	return fmt.Sprintf("DROP TRIGGER IF EXISTS %s.%s;\nCREATE DEFINER=%s@%s TRIGGER %s %s %s ON %s.%s %s\n%s", dbQ, nameQ, userQ, hostQ, nameQ, timing, event, dbQ, tableQ, each, body), nil
}
