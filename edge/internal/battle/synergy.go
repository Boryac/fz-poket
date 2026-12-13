package battle

import "hash/fnv"

// ActiveSynergy represents an active Origin (2/4/6 or 2/4), Class (2/4/6 or 2/4), or Cross-Axis Combo.
type ActiveSynergy struct {
	ID      string `json:"id"`
	Name    string `json:"name"`
	Axis    string `json:"axis"` // origin | class | combo
	Count   int    `json:"count"`
	Level   int    `json:"level"`
	Tier    string `json:"tier"` // bronze | gold | prismatic | combo
	IsCombo bool   `json:"isCombo,omitempty"`
	Desc    string `json:"desc"`
}

type synergyMeta struct {
	ID       string
	Name     string
	Axis     string // origin | class
	Vertical bool   // true: 2/4/6 (bronze/gold/prismatic); false: 2/4 (bronze/gold)
	Desc2    string
	Desc4    string
	Desc6    string
}

var allSynergies = []synergyMeta{
	// 8 Origins (地域特质)
	{
		ID:       "food",
		Name:     "烟火食肆",
		Axis:     "origin",
		Vertical: true,
		Desc2:    "每轮首次答错保留4分且不断连击",
		Desc4:    "每轮前2次答错保留5分，且每题+2s",
		Desc6:    "【棱彩·满汉全席】每轮前3错保6分，每题+3s且答对额外+3分",
	},
	{
		ID:       "temple",
		Name:     "禅韵古刹",
		Axis:     "origin",
		Vertical: false,
		Desc2:    "免疫本局首次负面事件或对手干扰",
		Desc4:    "免疫前2次负面/干扰并反+3分；第8-10题答对+3分",
	},
	{
		ID:       "elegance",
		Name:     "闽都风雅",
		Axis:     "origin",
		Vertical: true,
		Desc2:    "2连对起每题答对+2分",
		Desc4:    "2连对起每题+4分；4连对送1次破局",
		Desc6:    "【棱彩·文脉盛世】连击每层+2分(上限+8)，3连起每次答对给对手施放迷雾",
	},
	{
		ID:       "heroes",
		Name:     "海丝英杰",
		Axis:     "origin",
		Vertical: true,
		Desc2:    "每轮获得1次「破局」排错技能",
		Desc4:    "每轮2次「破局」，使用破局答对+3分",
		Desc6:    "【棱彩·破浪斩鲸】每轮3破局+1换题，技能题答对得分×1.35",
	},
	{
		ID:       "scenery",
		Name:     "榕城山水",
		Axis:     "origin",
		Vertical: true,
		Desc2:    "每题+3s；剩≥10s快答对+2分",
		Desc4:    "每题+5s；剩≥12s快答对+4分",
		Desc6:    "【棱彩·山水入画】每题+6s；快答+6分；每轮首次超时保底+5分",
	},
	{
		ID:       "sanfang",
		Name:     "三坊七巷",
		Axis:     "origin",
		Vertical: false,
		Desc2:    "擅长分类题答对+2分",
		Desc4:    "擅长题+4分，擅长权重提至75%，主场答对赠1次干扰(每轮1次)",
	},
	{
		ID:       "minriver",
		Name:     "江海潮声",
		Axis:     "origin",
		Vertical: false,
		Desc2:    "落后时答对+3分",
		Desc4:    "落后时+5分；反超触发潮涌+6分并获1层护盾",
	},
	{
		ID:       "folk",
		Name:     "乡土民俗",
		Axis:     "origin",
		Vertical: false,
		Desc2:    "正面事件权重+60%，负面-40%",
		Desc4:    "同左，且任意事件后下题答对+5分",
	},

	// 5 Classes (技艺职业)
	{
		ID:       "scholar",
		Name:     "文士",
		Axis:     "class",
		Vertical: true,
		Desc2:    "答对有15%概率触发「文心暴击」得分×1.4",
		Desc4:    "暴击率30%，且连击≥3时额外+2分",
		Desc6:    "【棱彩·翰林宗师】暴击率50%，暴击倍率×1.55",
	},
	{
		ID:       "artisan",
		Name:     "匠师",
		Axis:     "class",
		Vertical: false,
		Desc2:    "开局锻造+1次「破局」技能",
		Desc4:    "锻造+1「破局」+1「换题」+1「加注」，高星卡提供额外战力分",
	},
	{
		ID:       "guardian",
		Name:     "镇岳",
		Axis:     "class",
		Vertical: false,
		Desc2:    "8人局受击扣血-3 HP；1v1获1层事件护盾",
		Desc4:    "8人局受击扣血-7 HP；1v1获2层护盾且容错+1",
	},
	{
		ID:       "merchant",
		Name:     "商贾",
		Axis:     "class",
		Vertical: true,
		Desc2:    "8人局每阶段+2金币；1v1答对赏金+2分",
		Desc4:    "8人局每阶段+4金币；1v1答对赏金+4分",
		Desc6:    "【棱彩·海丝巨贾】8人局每阶段+7金币(利息上限7)；1v1答对+6分",
	},
	{
		ID:       "oracle",
		Name:     "占卜",
		Axis:     "class",
		Vertical: false,
		Desc2:    "每轮首题自动排除1个错项，正面事件+30%",
		Desc4:    "每轮前2题自动排除1个错项，正面事件+60%",
	},
}

var classPool = []string{"scholar", "artisan", "guardian", "merchant", "oracle"}

// ClassForCard deterministically assigns one of the 5 Classes to any card ID + origin tags.
// This keeps shared/cards.json untouched while giving all 63 cards a rich dual-axis identity.
func ClassForCard(cardDefID string, originTags []string) string {
	// Bias primary theme toward a natural TFT class, with deterministic hash tie-breaker.
	h := fnv.New32a()
	_, _ = h.Write([]byte(cardDefID))
	v := int(h.Sum32())
	if len(originTags) > 0 {
		switch originTags[0] {
		case "elegance", "sanfang":
			if v%3 != 0 {
				return "scholar"
			}
		case "heroes", "food":
			if v%3 != 0 {
				return "artisan"
			}
		case "temple", "scenery":
			if v%3 != 0 {
				return "guardian"
			}
		case "minriver":
			if v%3 != 0 {
				return "merchant"
			}
		case "folk":
			if v%3 != 0 {
				return "oracle"
			}
		}
	}
	return classPool[v%len(classPool)]
}

// SynergyProfile holds compiled numeric modifiers from Origins, Classes, and Combos.
type SynergyProfile struct {
	Active             []ActiveSynergy
	Levels             map[string]int
	Combos             map[string]bool
	ExtraSeconds       int
	WrongForgives      int
	WrongKeepPoints    int
	NegativeShields    int
	BreakCharges       int
	SwapCharges        int
	WagerCharges       int
	SabotageCharges    int
	BreakBonusPoints   int
	SkillScoreMult     float64 // 1.0 default, 1.35 for heroes-6
	ComboBonus         int
	EleganceScaling    bool
	EleganceFogOn3     bool
	FoodFlatBonus      int
	SceneryTimeoutSave bool
	TempleReflectBonus int
	SanfangSabotageRef bool
	PreferredBonus     int
	PreferredPercent   int
	UnderdogBonus      int
	SurpassBonus       int
	SurpassShield      bool
	FastThresholdSec   int
	FastBonus          int
	EventPosWeightMult float64
	EventNegRateMult   float64
	PostEventBonus     int
	LateRoundBonus     int
	FlatAllCorrect     int

	// Class modifiers
	CritChance         float64 // scholar
	CritMult           float64 // 1.4 or 1.55
	DamageReduction    int     // guardian (8-player HP reduction)
	ExtraGoldPerStage  int     // merchant (8-player)
	MaxInterestCap     int     // 5 default, 7 for merchant-6
	MerchantBountyPts  int     // 1v1 bounty pts
	OracleAutoElims    int     // auto-eliminate wrong option per round
	ArtisanStarBonus   bool    // 2★/3★ cards give extra combat score
}

// EvaluateSynergies computes active Origins, Classes, and Cross-Axis Combos from card tags.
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
		Combos:             make(map[string]bool),
		SkillScoreMult:     1.0,
		EventPosWeightMult: 1.0,
		EventNegRateMult:   1.0,
		CritMult:           1.4,
		MaxInterestCap:     5,
	}

	baseActiveCount := 0
	for _, meta := range allSynergies {
		c := counts[meta.ID]
		lvl := 0
		tier := ""
		desc := ""
		if meta.Vertical {
			switch {
			case c >= 6:
				lvl = 6
				tier = "prismatic"
				desc = meta.Desc6
			case c >= 4:
				lvl = 4
				tier = "gold"
				desc = meta.Desc4
			case c >= 2:
				lvl = 2
				tier = "bronze"
				desc = meta.Desc2
			}
		} else {
			switch {
			case c >= 4:
				lvl = 4
				tier = "gold"
				desc = meta.Desc4
			case c >= 2:
				lvl = 2
				tier = "bronze"
				desc = meta.Desc2
			}
		}
		if lvl == 0 {
			continue
		}
		baseActiveCount++
		prof.Levels[meta.ID] = lvl
		prof.Active = append(prof.Active, ActiveSynergy{
			ID:    meta.ID,
			Name:  meta.Name,
			Axis:  meta.Axis,
			Count: c,
			Level: lvl,
			Tier:  tier,
			Desc:  desc,
		})

		switch meta.ID {
		case "food":
			switch lvl {
			case 2:
				prof.WrongForgives += 1
				prof.WrongKeepPoints = 4
			case 4:
				prof.WrongForgives += 2
				prof.WrongKeepPoints = 5
				prof.ExtraSeconds += 2
			case 6:
				prof.WrongForgives += 3
				prof.WrongKeepPoints = 6
				prof.ExtraSeconds += 3
				prof.FoodFlatBonus = 3
			}
		case "temple":
			if lvl == 2 {
				prof.NegativeShields += 1
			} else {
				prof.NegativeShields += 2
				prof.LateRoundBonus = 3
				prof.TempleReflectBonus = 3
			}
		case "elegance":
			switch lvl {
			case 2:
				prof.ComboBonus += 2
			case 4:
				prof.ComboBonus += 4
			case 6:
				prof.ComboBonus += 4
				prof.EleganceScaling = true
				prof.EleganceFogOn3 = true
			}
		case "heroes":
			switch lvl {
			case 2:
				prof.BreakCharges += 1
			case 4:
				prof.BreakCharges += 2
				prof.BreakBonusPoints += 3
			case 6:
				prof.BreakCharges += 3
				prof.SwapCharges++
				prof.BreakBonusPoints += 3
				prof.SkillScoreMult = 1.35
			}
		case "scenery":
			switch lvl {
			case 2:
				prof.ExtraSeconds += 3
				prof.FastThresholdSec = 10
				prof.FastBonus = 2
			case 4:
				prof.ExtraSeconds += 5
				prof.FastThresholdSec = 12
				prof.FastBonus = 4
			case 6:
				prof.ExtraSeconds += 6
				prof.FastThresholdSec = 10
				prof.FastBonus = 6
				prof.SceneryTimeoutSave = true
			}
		case "sanfang":
			if lvl == 2 {
				prof.PreferredBonus += 2
			} else {
				prof.PreferredBonus += 4
				prof.PreferredPercent = 75
				prof.SanfangSabotageRef = true
			}
		case "minriver":
			if lvl == 2 {
				prof.UnderdogBonus += 3
			} else {
				prof.UnderdogBonus += 5
				prof.SurpassBonus = 6
				prof.SurpassShield = true
			}
		case "folk":
			prof.EventPosWeightMult += 0.6
			prof.EventNegRateMult *= 0.6
			if lvl == 4 {
				prof.PostEventBonus = 5
			}
		case "scholar":
			switch lvl {
			case 2:
				prof.CritChance = 0.15
			case 4:
				prof.CritChance = 0.30
				prof.ComboBonus += 2
			case 6:
				prof.CritChance = 0.50
				prof.CritMult = 1.55
				prof.ComboBonus += 2
			}
		case "artisan":
			if lvl == 2 {
				prof.BreakCharges += 1
			} else {
				prof.BreakCharges += 1
				prof.SwapCharges += 1
				prof.WagerCharges += 1
				prof.ArtisanStarBonus = true
			}
		case "guardian":
			if lvl == 2 {
				prof.DamageReduction = 3
				prof.NegativeShields += 1
			} else {
				prof.DamageReduction = 7
				prof.NegativeShields += 2
				prof.WrongForgives += 1
				if prof.WrongKeepPoints < 4 {
					prof.WrongKeepPoints = 4
				}
			}
		case "merchant":
			switch lvl {
			case 2:
				prof.ExtraGoldPerStage = 2
				prof.MerchantBountyPts = 2
			case 4:
				prof.ExtraGoldPerStage = 4
				prof.MerchantBountyPts = 4
			case 6:
				prof.ExtraGoldPerStage = 7
				prof.MaxInterestCap = 7
				prof.MerchantBountyPts = 6
			}
		case "oracle":
			if lvl == 2 {
				prof.OracleAutoElims = 1
				prof.EventPosWeightMult += 0.3
			} else {
				prof.OracleAutoElims = 2
				prof.EventPosWeightMult += 0.6
			}
		}
	}

	// Cross-Axis Combos (复合合鸣)
	addCombo := func(id, name, desc string) {
		prof.Combos[id] = true
		prof.Active = append(prof.Active, ActiveSynergy{
			ID:      id,
			Name:    name,
			Axis:    "combo",
			Count:   2,
			Level:   1,
			Tier:    "combo",
			IsCombo: true,
			Desc:    desc,
		})
	}

	if prof.Levels["sanfang"] >= 2 && prof.Levels["food"] >= 2 {
		addCombo("combo_fangxiang_food", "合鸣·坊巷烟火", "三坊七巷+烟火食肆：主场题额外+2分，且额外+1次容错")
		prof.PreferredBonus += 2
		prof.WrongForgives++
	}
	if prof.Levels["temple"] >= 2 && prof.Levels["elegance"] >= 2 {
		addCombo("combo_temple_elegance", "合鸣·古刹风雅", "禅韵古刹+闽都风雅：持有护盾时连击额外+2分")
	}
	if prof.Levels["heroes"] >= 2 && prof.Levels["minriver"] >= 2 {
		addCombo("combo_heroes_minriver", "合鸣·海丝潮声", "海丝英杰+江海潮声：落后时使用技能答对触发怒涛+5分")
	}
	if prof.Levels["scenery"] >= 2 && prof.Levels["folk"] >= 2 {
		addCombo("combo_scenery_folk", "合鸣·山水民俗", "榕城山水+乡土民俗：随机事件题快答对额外+4分")
	}
	if baseActiveCount >= 4 {
		addCombo("combo_pinduoduo", "合鸣·百花齐放", "激活≥4个特质/职业（拼多多）：全题答对+3分，赠1次「干扰」")
		prof.FlatAllCorrect += 3
		prof.SabotageCharges++
	} else if len(cardTags) >= 5 && baseActiveCount <= 1 {
		addCombo("combo_lone_wolf", "合鸣·孤胆独行", "≥5卡独狼阵（激活羁绊≤1）：全题答对+4分，赠1次「破局」与「加注」")
		prof.FlatAllCorrect += 4
		prof.BreakCharges++
		prof.WagerCharges++
	}

	return prof
}
