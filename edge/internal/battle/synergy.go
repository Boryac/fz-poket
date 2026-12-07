package battle

// SynergyTier represents an active synergy threshold (2 or 4).
type ActiveSynergy struct {
	ID    string `json:"id"`
	Name  string `json:"name"`
	Count int    `json:"count"`
	Level int    `json:"level"` // 0, 2, or 4
	Desc  string `json:"desc"`
}

type synergyMeta struct {
	ID    string
	Name  string
	Desc2 string
	Desc4 string
}

var allSynergies = []synergyMeta{
	{ID: "food", Name: "烟火食肆", Desc2: "每轮首次答错保留4分且不断连击", Desc4: "每轮前2次答错保留5分，且每题+2s"},
	{ID: "temple", Name: "禅韵古刹", Desc2: "免疫本局首次负面随机事件", Desc4: "免疫前2次负面事件；第8-10题答对+3分"},
	{ID: "elegance", Name: "闽都风雅", Desc2: "2连对起每题答对+2分", Desc4: "2连对起每题+4分；5连对送1次排错"},
	{ID: "heroes", Name: "海丝英杰", Desc2: "每轮获得1次「破局」排错技能", Desc4: "每轮2次「破局」，使用后答对+2分"},
	{ID: "scenery", Name: "榕城山水", Desc2: "每题+3s；剩≥10s快答对+2分", Desc4: "每题+5s；剩≥12s快答对+4分"},
	{ID: "sanfang", Name: "三坊七巷", Desc2: "擅长分类题答对+2分", Desc4: "擅长题+4分，擅长权重提至75%"},
	{ID: "minriver", Name: "江海潮声", Desc2: "落后时答对+3分", Desc4: "落后时+5分；反超触发1次潮涌+5分"},
	{ID: "folk", Name: "乡土民俗", Desc2: "正面事件权重+50%，负面-30%", Desc4: "同左，且任意事件后下题答对+4分"},
}

// SynergyProfile holds the compiled numeric modifiers from a player's active synergies.
type SynergyProfile struct {
	Active              []ActiveSynergy
	Levels              map[string]int
	ExtraSeconds        int
	WrongForgives       int
	WrongKeepPoints     int
	NegativeShields     int
	BreakCharges        int
	BreakBonusPoints    int
	ComboBonus          int
	PreferredBonus      int
	PreferredPercent    int
	UnderdogBonus       int
	SurpassBonus        int
	FastThresholdSec    int
	FastBonus           int
	EventPosWeightMult  float64
	EventNegRateMult    float64
	PostEventBonus      int
	LateRoundBonus      int
}

// EvaluateSynergies computes active 2/4-piece synergies and numeric modifiers from card tags.
func EvaluateSynergies(cardTags [][]string, bonusTags map[string]int) SynergyProfile {
	counts := make(map[string]int, len(allSynergies))
	for _, tags := range cardTags {
		seen := make(map[string]bool, len(tags))
		for _, t := range tags {
			if !seen[t] {
				counts[t]++
				seen[t] = true
			}
		}
	}
	for k, v := range bonusTags {
		if v > 0 {
			counts[k] += v
		}
	}

	prof := SynergyProfile{
		Levels:             make(map[string]int, len(allSynergies)),
		EventPosWeightMult: 1.0,
		EventNegRateMult:   1.0,
	}

	for _, meta := range allSynergies {
		c := counts[meta.ID]
		lvl := 0
		desc := ""
		if c >= 4 {
			lvl = 4
			desc = meta.Desc4
		} else if c >= 2 {
			lvl = 2
			desc = meta.Desc2
		}
		if lvl == 0 {
			continue
		}
		prof.Levels[meta.ID] = lvl
		prof.Active = append(prof.Active, ActiveSynergy{
			ID:    meta.ID,
			Name:  meta.Name,
			Count: c,
			Level: lvl,
			Desc:  desc,
		})
		switch meta.ID {
		case "food":
			if lvl == 2 {
				prof.WrongForgives = 1
				prof.WrongKeepPoints = 4
			} else {
				prof.WrongForgives = 2
				prof.WrongKeepPoints = 5
				prof.ExtraSeconds += 2
			}
		case "temple":
			if lvl == 2 {
				prof.NegativeShields = 1
			} else {
				prof.NegativeShields = 2
				prof.LateRoundBonus = 3
			}
		case "elegance":
			if lvl == 2 {
				prof.ComboBonus = 2
			} else {
				prof.ComboBonus = 4
			}
		case "heroes":
			if lvl == 2 {
				prof.BreakCharges = 1
			} else {
				prof.BreakCharges = 2
				prof.BreakBonusPoints = 2
			}
		case "scenery":
			if lvl == 2 {
				prof.ExtraSeconds += 3
				prof.FastThresholdSec = 10
				prof.FastBonus = 2
			} else {
				prof.ExtraSeconds += 5
				prof.FastThresholdSec = 12
				prof.FastBonus = 4
			}
		case "sanfang":
			if lvl == 2 {
				prof.PreferredBonus = 2
			} else {
				prof.PreferredBonus = 4
				prof.PreferredPercent = 75
			}
		case "minriver":
			if lvl == 2 {
				prof.UnderdogBonus = 3
			} else {
				prof.UnderdogBonus = 5
				prof.SurpassBonus = 5
			}
		case "folk":
			prof.EventPosWeightMult = 1.5
			prof.EventNegRateMult = 0.7
			if lvl == 4 {
				prof.PostEventBonus = 4
			}
		}
	}
	return prof
}
