package backup

import "strings"

// tarChangedOK reports whether GNU tar exited because a live file changed
// while it was being read. Exit status 1 in that case still leaves a usable archive.
func tarChangedOK(code int, out []byte) bool {
	if code != 1 {
		return false
	}
	saw := false
	for _, line := range strings.Split(string(out), "\n") {
		line = strings.TrimSpace(line)
		if line == "" {
			continue
		}
		low := strings.ToLower(line)
		switch {
		case strings.Contains(low, "file changed as we read it"),
			strings.Contains(low, "file removed before we read it"):
			saw = true
		case strings.Contains(low, "exiting with failure status due to previous errors"):
		default:
			return false
		}
	}
	return saw
}
