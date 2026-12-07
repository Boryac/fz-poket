package battle

import "math/rand/v2"

// QuestionEvent represents a random in-battle event attached to a single question.
type QuestionEvent struct {
	Type              string `json:"type"`
	Name              string `json:"name"`
	Desc              string `json:"desc"`
	Polarity          string `json:"polarity"` // positive | negative | neutral
	HiddenOption      *int   `json:"hiddenOption,omitempty"`
	EliminatedOptions []int  `json:"eliminatedOptions,omitempty"`
	NegatedBySynergy  bool   `json:"negatedBySynergy,omitempty"`
}

const (
	EventOptionVanish = "option_vanish"
	EventDoubleScore  = "double_score"
	EventRushClock    = "rush_clock"
	EventFiftyFifty   = "fifty_fifty"
	EventBlurOptions  = "blur_options"
	EventStealPoint   = "steal_point"
)

type eventTemplate struct {
	Type     string
	Name     string
	Desc     string
	Polarity string
	Weight   float64
}

var eventPool = []eventTemplate{
	{Type: EventOptionVanish, Name: "迷雾遮眼", Desc: "随机1个选项被迷雾遮蔽（仍可盲选）", Polarity: "negative", Weight: 20},
	{Type: EventDoubleScore, Name: "鸿运当头", Desc: "本题答对得分翻倍", Polarity: "positive", Weight: 18},
	{Type: EventRushClock, Name: "电光火石", Desc: "限时缩短为8秒，答对额外+5分", Polarity: "negative", Weight: 16},
	{Type: EventFiftyFifty, Name: "灵光乍现", Desc: "直接排除2个错误选项", Polarity: "positive", Weight: 16},
	{Type: EventBlurOptions, Name: "雾里看花", Desc: "前3.5秒选项文字模糊", Polarity: "negative", Weight: 15},
	{Type: EventStealPoint, Name: "顺手牵羊", Desc: "答对额外从对手偷取3分", Polarity: "neutral", Weight: 15},
}

// RollQuestionEvent decides whether a question triggers a random event (22% base, 2-5 per round).
func RollQuestionEvent(q Question, qIndex, totalQuestions, roundEventCount int, lastEventType string, p *Player, rng *rand.Rand) *QuestionEvent {
	if roundEventCount >= 5 {
		return nil
	}
	remaining := totalQuestions - qIndex
	neededMin := 2 - roundEventCount
	trigger := false
	if neededMin > 0 && remaining <= neededMin {
		trigger = true
	} else {
		prob := 0.22
		if rng.Float64() < prob {
			trigger = true
		}
	}
	if !trigger {
		return nil
	}

	posMult := p.Synergy.EventPosWeightMult
	negMult := p.Synergy.EventNegRateMult
	if posMult <= 0 {
		posMult = 1.0
	}
	if negMult <= 0 {
		negMult = 1.0
	}

	var candidates []eventTemplate
	totalWeight := 0.0
	for _, tpl := range eventPool {
		if tpl.Type == lastEventType {
			continue
		}
		w := tpl.Weight
		if tpl.Polarity == "positive" {
			w *= posMult
		} else if tpl.Polarity == "negative" {
			w *= negMult
		}
		tpl.Weight = w
		candidates = append(candidates, tpl)
		totalWeight += w
	}
	if len(candidates) == 0 || totalWeight <= 0 {
		return nil
	}

	pick := rng.Float64() * totalWeight
	chosen := candidates[0]
	for _, c := range candidates {
		pick -= c.Weight
		if pick <= 0 {
			chosen = c
			break
		}
	}

	ev := &QuestionEvent{
		Type:     chosen.Type,
		Name:     chosen.Name,
		Desc:     chosen.Desc,
		Polarity: chosen.Polarity,
	}

	if ev.Polarity == "negative" && p.NegativeShields > 0 {
		p.NegativeShields--
		ev.NegatedBySynergy = true
		if p.HasAugment("fengxionghuaji") {
			p.Score += 3
		}
		return ev
	}

	switch ev.Type {
	case EventOptionVanish:
		if len(q.Options) > 0 {
			idx := rng.IntN(len(q.Options))
			ev.HiddenOption = &idx
		}
	case EventFiftyFifty:
		var wrongs []int
		for i := range q.Options {
			if i != q.Answer {
				wrongs = append(wrongs, i)
			}
		}
		rng.Shuffle(len(wrongs), func(i, j int) { wrongs[i], wrongs[j] = wrongs[j], wrongs[i] })
		if len(wrongs) >= 2 {
			ev.EliminatedOptions = wrongs[:2]
		} else {
			ev.EliminatedOptions = wrongs
		}
	}
	return ev
}
