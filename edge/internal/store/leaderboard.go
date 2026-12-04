package store

import (
	"context"
	"time"
)

// LeaderboardEntry is an anonymous weekly ranking row.
type LeaderboardEntry struct {
	PlayerID    string `json:"player_id"`
	DisplayName string `json:"display_name"`
	PacksOpened int    `json:"packs_opened"`
}

// WeeklyLeaderboard ranks players by packs opened in the given week
// (YYYY-MM-DD date or YYYY-Www ISO week). Anonymous display: first 8 chars of player id.
func (s *Store) WeeklyLeaderboard(ctx context.Context, week string, limit int) ([]LeaderboardEntry, error) {
	if week == "" {
		week = time.Now().Format("2006-01-02")
	}
	start, end, ok := weekBounds(week)
	if !ok {
		return nil, nil
	}
	if limit <= 0 || limit > 100 {
		limit = 50
	}
	rows, err := s.DB.QueryContext(ctx,
		`SELECT player_id, COUNT(*) AS opened
		 FROM packs
		 WHERE opened_at >= ? AND opened_at < ?
		 GROUP BY player_id
		 ORDER BY opened DESC, player_id ASC
		 LIMIT ?`,
		start, end, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []LeaderboardEntry
	for rows.Next() {
		var e LeaderboardEntry
		if err := rows.Scan(&e.PlayerID, &e.PacksOpened); err != nil {
			return nil, err
		}
		e.DisplayName = e.PlayerID[:min(8, len(e.PlayerID))]
		out = append(out, e)
	}
	return out, rows.Err()
}

// weekBounds converts a week selector (2006-01-02 date or 2006-Www) to [start, end).
func weekBounds(week string) (int64, int64, bool) {
	if len(week) == 10 {
		t, err := time.ParseInLocation("2006-01-02", week, time.Local)
		if err != nil {
			return 0, 0, false
		}
		return t.Unix(), t.Add(24 * time.Hour).Unix(), true
	}
	if len(week) == 8 {
		year, weekNum, err := parseISOWeek(week)
		if err != nil {
			return 0, 0, false
		}
		// ISO week start (Monday)
		_, start := isoWeekStart(year, weekNum)
		return start.Unix(), start.AddDate(0, 0, 7).Unix(), true
	}
	return 0, 0, false
}

func parseISOWeek(s string) (int, int, error) {
	if len(s) != 8 || s[4] != '-' || s[5] != 'W' {
		return 0, 0, nil
	}
	y := atoiSafe(s[:4])
	w := atoiSafe(s[6:])
	if y == 0 || w == 0 || w > 53 {
		return 0, 0, nil
	}
	return y, w, nil
}

func atoiSafe(s string) int {
	n := 0
	for _, c := range s {
		if c < '0' || c > '9' {
			return 0
		}
		n = n*10 + int(c-'0')
	}
	return n
}

// isoWeekStart returns the Monday of the given ISO year/week.
func isoWeekStart(year, week int) (time.Time, time.Time) {
	jan4 := time.Date(year, 1, 4, 0, 0, 0, 0, time.Local)
	days := (int(jan4.Weekday()) + 6) % 7
	monday := jan4.AddDate(0, 0, -days)
	monday = monday.AddDate(0, 0, (week-1)*7)
	return monday, monday
}

func min(a, b int) int {
	if a < b {
		return a
	}
	return b
}
