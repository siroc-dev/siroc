package software

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"
)

const (
	vodModuleOwner = "frank-kios"
	vodModuleRepo  = "nginx-vod-module"
	vodChoiceOn    = "on"
	vodChoiceOff   = "off"
)

func vodHeadURL() string {
	return "https://api.github.com/repos/" + vodModuleOwner + "/" + vodModuleRepo + "/commits/HEAD"
}

func vodModuleArchive(commit string) string {
	return "https://github.com/" + vodModuleOwner + "/" + vodModuleRepo + "/archive/" + commit + ".tar.gz"
}

func vodModuleStamp(commit string) string {
	short := commit
	if len(short) > 12 {
		short = short[:12]
	}
	return vodModuleOwner + "@" + short
}

// vodHeadCommit is the default-branch tip of nginx-vod-module.
// The module is never pinned, so each check builds whatever git has now.
func vodHeadCommit() (string, error) {
	return fetchVodHead(vodHeadURL())
}

func fetchVodHead(url string) (string, error) {
	req, err := http.NewRequest(http.MethodGet, url, nil)
	if err != nil {
		return "", err
	}
	req.Header.Set("Accept", "application/vnd.github+json")
	req.Header.Set("User-Agent", "siroc")
	client := &http.Client{Timeout: 20 * time.Second}
	res, err := client.Do(req)
	if err != nil {
		return "", fmt.Errorf("nginx-vod-module head: %w", err)
	}
	defer res.Body.Close()
	body, err := io.ReadAll(io.LimitReader(res.Body, 1<<20))
	if err != nil {
		return "", fmt.Errorf("nginx-vod-module head: %w", err)
	}
	if res.StatusCode != http.StatusOK {
		return "", fmt.Errorf("nginx-vod-module head: HTTP %d", res.StatusCode)
	}
	return parseVodHead(body)
}

func parseVodHead(body []byte) (string, error) {
	var resp struct {
		SHA string `json:"sha"`
	}
	if err := json.Unmarshal(body, &resp); err != nil {
		return "", fmt.Errorf("nginx-vod-module head: %w", err)
	}
	sha := strings.ToLower(strings.TrimSpace(resp.SHA))
	if !validVodCommit(sha) {
		return "", fmt.Errorf("nginx-vod-module head: invalid commit %q", resp.SHA)
	}
	return sha, nil
}

func validVodCommit(sha string) bool {
	if len(sha) != 40 {
		return false
	}
	for _, c := range sha {
		if (c < '0' || c > '9') && (c < 'a' || c > 'f') {
			return false
		}
	}
	return true
}

// stampBase drops the vod token so turning the module off does not rebuild Lua.
func stampBase(stamp string) string {
	const key = " vod="
	i := strings.Index(stamp, key)
	if i < 0 {
		return stamp
	}
	rest := stamp[i+len(key):]
	if j := strings.Index(rest, " "); j >= 0 {
		return stamp[:i] + stamp[i+len(key)+j:]
	}
	return strings.TrimSpace(stamp[:i])
}

func stampVod(stamp string) string {
	const key = " vod="
	i := strings.Index(stamp, key)
	if i < 0 {
		return ""
	}
	rest := stamp[i+len(key):]
	if j := strings.Index(rest, " "); j >= 0 {
		return rest[:j]
	}
	return rest
}

// parseVodChoice reads the saved install choice. An empty choice keeps a module
// that is already on disk, so an older server does not lose VOD on upgrade.
func parseVodChoice(raw string, moduleExists bool) bool {
	switch strings.TrimSpace(raw) {
	case vodChoiceOn:
		return true
	case vodChoiceOff:
		return false
	default:
		return moduleExists
	}
}
