//go:build linux

package dbmgmt

import "fmt"

// EnsurePMAAdmin keeps the administrator phpMyAdmin login in sync with password.
func (m *Manager) EnsurePMAAdmin(password string) error {
	if m.Engine() == "" {
		return fmt.Errorf("MySQL/MariaDB is not installed")
	}
	sql, err := PMAAdminSQL(password)
	if err != nil {
		return err
	}
	return mysqlExec(sql)
}
