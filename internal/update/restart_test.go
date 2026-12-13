package update

import (
	"testing"
	"time"
)

func TestRestartDue(t *testing.T) {
	start := time.Date(2026, 11, 28, 13, 0, 0, 0, time.UTC)
	if restartDue(time.Time{}, start) || restartDue(start, time.Time{}) {
		t.Fatal("missing time is not due")
	}
	if restartDue(start, start) || restartDue(start.Add(-time.Second), start) {
		t.Fatal("older or same binary is not due")
	}
	if !restartDue(start.Add(time.Minute), start) {
		t.Fatal("replaced binary should restart the running process")
	}
}
