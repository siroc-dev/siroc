package update

import "time"

// restartDue reports that the binary on disk was replaced after the running
// process started, so the process is still the previous version.
func restartDue(binary, process time.Time) bool {
	if binary.IsZero() || process.IsZero() {
		return false
	}
	return binary.After(process)
}
