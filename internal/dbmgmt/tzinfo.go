package dbmgmt

import "path"

func tzinfoBinNames() []string {
	return []string{"mysql_tzinfo_to_sql", "mariadb-tzinfo-to-sql"}
}

// tzinfoSearchPaths lists locations outside PATH. Source builds install the
// tool under /opt/siroc/db, and packages sometimes leave it out of PATH.
func tzinfoSearchPaths(engine string) []string {
	dirs := []string{
		"/usr/bin",
		"/usr/sbin",
		"/usr/local/bin",
		"/usr/local/mysql/bin",
		path.Join("/opt/siroc/db", engine, "bin"),
		"/opt/siroc/db/mysql/bin",
		"/opt/siroc/db/mariadb/bin",
	}
	var out []string
	seen := map[string]bool{}
	for _, dir := range dirs {
		for _, name := range tzinfoBinNames() {
			p := path.Join(dir, name)
			if seen[p] {
				continue
			}
			seen[p] = true
			out = append(out, p)
		}
	}
	return out
}

// tzinfoClientPackage is the apt package that ships the timezone loader.
// MariaDB keeps it in the client package, which is not installed when apt
// skips recommended packages.
func tzinfoClientPackage(engine string, mariadbServer, mysqlCommunity, mysqlDistro bool) string {
	if engine == "mariadb" {
		if mariadbServer {
			return "mariadb-client"
		}
		return ""
	}
	if mysqlCommunity {
		return "mysql-community-client"
	}
	if mysqlDistro {
		return "mysql-client"
	}
	return ""
}
