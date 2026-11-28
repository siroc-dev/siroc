//go:build linux

package dbmgmt

import (
	"fmt"
	"strings"
)

// RepairDefiners points views and triggers at an account that still exists.
// Dropping user@% leaves imported objects with error 1449 until their definer moves.
func (m *Manager) RepairDefiners() error {
	if m.Engine() == "" {
		return nil
	}
	accounts, err := mysqlAccounts()
	if err != nil {
		return err
	}
	return m.repairDefiners(accounts, nil)
}

// repairDefiners rewrites definers whose host is missing. ignore lists hosts that
// are about to be dropped, so the rewrite happens before DROP USER.
func (m *Manager) repairDefiners(accounts map[string][]string, ignore map[string]map[string]bool) error {
	schemas, err := m.Schemas()
	if err != nil {
		return err
	}
	var first error
	for _, schema := range schemas {
		if err := repairSchemaDefiners(schema, accounts, ignore); err != nil && first == nil {
			first = err
		}
	}
	return first
}

func mysqlAccounts() (map[string][]string, error) {
	raw, err := mysqlQuery("SELECT CONCAT(User, '\t', Host) FROM mysql.user")
	if err != nil {
		return nil, err
	}
	out := map[string][]string{}
	for _, line := range strings.Split(raw, "\n") {
		user, host, ok := strings.Cut(strings.TrimRight(line, "\r"), "\t")
		user = strings.TrimSpace(user)
		host = strings.TrimSpace(host)
		if !ok || user == "" || host == "" {
			continue
		}
		out[user] = append(out[user], host)
	}
	return out, nil
}

func repairSchemaDefiners(schema string, accounts map[string][]string, ignore map[string]map[string]bool) error {
	if _, ok := quoteIdent(schema); !ok {
		return nil
	}
	var first error
	note := func(err error) {
		if err != nil && first == nil {
			first = err
		}
	}
	raw, err := mysqlQuery(fmt.Sprintf("SELECT CONCAT(TABLE_NAME, '\t', DEFINER, '\t', IFNULL(SECURITY_TYPE,'DEFINER')) FROM information_schema.VIEWS WHERE TABLE_SCHEMA = %s", sqlLiteral(schema)))
	if err != nil {
		return err
	}
	for _, line := range splitLines(raw) {
		name, definer, security, ok := split3(line)
		if !ok {
			continue
		}
		user, host, ok := splitDefiner(definer)
		if !ok {
			continue
		}
		next := retargetHost(user, host, accounts, ignore)
		if next == "" {
			continue
		}
		body, err := definerBody(fmt.Sprintf("SELECT CONCAT(VIEW_DEFINITION, '\n%s') FROM information_schema.VIEWS WHERE TABLE_SCHEMA = %s AND TABLE_NAME = %s", definerMark, sqlLiteral(schema), sqlLiteral(name)))
		if err != nil {
			note(err)
			continue
		}
		sql, err := viewReplaceSQL(schema, name, user, next, security, body)
		if err != nil {
			note(err)
			continue
		}
		note(mysqlExec(sql))
	}
	raw, err = mysqlQuery(fmt.Sprintf("SELECT CONCAT(TRIGGER_NAME, '\t', DEFINER, '\t', ACTION_TIMING, '\t', EVENT_MANIPULATION, '\t', EVENT_OBJECT_TABLE, '\t', IFNULL(ACTION_ORIENTATION,'ROW')) FROM information_schema.TRIGGERS WHERE TRIGGER_SCHEMA = %s", sqlLiteral(schema)))
	if err != nil {
		note(err)
		return first
	}
	for _, line := range splitLines(raw) {
		parts := strings.Split(line, "\t")
		if len(parts) != 6 {
			continue
		}
		name, definer, timing, event, table, orientation := parts[0], parts[1], parts[2], parts[3], parts[4], parts[5]
		user, host, ok := splitDefiner(definer)
		if !ok {
			continue
		}
		next := retargetHost(user, host, accounts, ignore)
		if next == "" {
			continue
		}
		body, err := definerBody(fmt.Sprintf("SELECT CONCAT(ACTION_STATEMENT, '\n%s') FROM information_schema.TRIGGERS WHERE TRIGGER_SCHEMA = %s AND TRIGGER_NAME = %s", definerMark, sqlLiteral(schema), sqlLiteral(name)))
		if err != nil {
			note(err)
			continue
		}
		sql, err := triggerReplaceSQL(schema, name, user, next, timing, event, table, orientation, body)
		if err != nil {
			note(err)
			continue
		}
		note(mysqlExec(sql))
	}
	return first
}

func definerBody(sql string) (string, error) {
	raw, err := mysqlQuery(sql)
	if err != nil {
		return "", err
	}
	body, ok := stripDefinerMarker(raw)
	if !ok {
		return "", fmt.Errorf("could not read the object definition")
	}
	return body, nil
}

func sqlLiteral(s string) string {
	return "'" + sqlQuote(s) + "'"
}

func splitLines(raw string) []string {
	var out []string
	for _, line := range strings.Split(raw, "\n") {
		line = strings.TrimRight(line, "\r")
		if strings.TrimSpace(line) == "" {
			continue
		}
		out = append(out, line)
	}
	return out
}

func split3(line string) (a, b, c string, ok bool) {
	parts := strings.Split(line, "\t")
	if len(parts) != 3 {
		return "", "", "", false
	}
	return parts[0], parts[1], parts[2], true
}
