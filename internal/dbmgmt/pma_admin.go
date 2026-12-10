package dbmgmt

import (
	"fmt"
	"strings"
)

// PMAAdminUser is the local MySQL account the panel uses for administrator phpMyAdmin.
// It is not a hosting-account login. The account name cannot be created from the panel
// because every panel user is prefixed with a Linux account name, and "siroc" is reserved.
const PMAAdminUser = "siroc_pma"

// PMAAdminSQL creates or updates a password login that can see every database.
// The account is accepted only from 127.0.0.1, which is how phpMyAdmin connects.
func PMAAdminSQL(password string) (string, error) {
	if len(password) < 8 {
		return "", fmt.Errorf("database password must be at least 8 characters")
	}
	user := sqlQuote(PMAAdminUser)
	pass := sqlQuote(password)
	host := "127.0.0.1"
	return strings.Join([]string{
		fmt.Sprintf("CREATE USER IF NOT EXISTS '%s'@'%s' IDENTIFIED BY '%s';", user, host, pass),
		fmt.Sprintf("ALTER USER '%s'@'%s' IDENTIFIED BY '%s';", user, host, pass),
		fmt.Sprintf("GRANT ALL PRIVILEGES ON *.* TO '%s'@'%s' WITH GRANT OPTION;", user, host),
		"FLUSH PRIVILEGES;",
	}, "\n"), nil
}
