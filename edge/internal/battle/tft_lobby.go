package battle

import (
	"fmt"
	"math/rand/v2"
	"time"
)

const (
	TftMaxPlayers   = 8
	TftStartHP      = 100
	TftStartGold    = 10
	TftStartLevel   = 3
	TftMaxLevel     = 7
	TftBenchCap     = 8
	TftPrepSeconds  = 22
	TftAugSeconds   = 18
	TftRerollCost   = 2
	TftLevelCost    = 4
	TftLevelXP      = 4
	TftBountyEntry  = 50
	TftBountyPool   = 400
)

var tftXPTable = map[int]int{
	3: 4,
	4: 8,
	5: 12,
	6: 20,
}

var tftBotNames = []string{
	"三坊弈士", "乌山书生", "鼓山行者", "马尾船长",
	"烟台茶客", "西湖画师", "白塔禅师", "闽江商贾",
}

// TftCardDef is a card definition in the shared 8-player shop pool.
type TftCardDef struct {
	ID     string   `json:"id"`
	Name   string   `json:"name"`
	Rarity string   `json:"rarity"`
	Cost   int      `json:"cost"`
	Tags   []string `json:"tags"`
}

func CostForRarity(rarity string) int {
	switch rarity {
	case "N":
		return 1
	case "R":
		return 2
	case "SR":
		return 3
	case "SSR", "UR":
		return 4
	default:
		return 1
	}
}

func TftUnitPower(rarity string, star int) int {
	base := 10
	switch rarity {
	case "R":
		base = 16
	case "SR":
		base = 26
	case "SSR":
		base = 40
	case "UR":
		base = 60
	}
	switch star {
	case 2:
		return (base * 18) / 10
	case 3:
		return (base * 32) / 10
	default:
		return base
	}
}

type TftUnit struct {
	InstanceID string   `json:"instanceId"`
	CardDefID  string   `json:"cardDefId"`
	Name       string   `json:"name"`
	Rarity     string   `json:"rarity"`
	Cost       int      `json:"cost"`
	Star       int      `json:"star"` // 1, 2, 3
	Power      int      `json:"power"`
	Tags       []string `json:"tags"`
}

type TftShopOffer struct {
	CardDefID string   `json:"cardDefId"`
	Name      string   `json:"name"`
	Rarity    string   `json:"rarity"`
	Cost      int      `json:"cost"`
	Tags      []string `json:"tags"`
	Bought    bool     `json:"bought"`
}

type TftSeat struct {
	Index            int             `json:"index"`
	PlayerID         string          `json:"playerId"`
	Name             string          `json:"name"`
	IsBot            bool            `json:"isBot"`
	HP               int             `json:"hp"`
	Gold             int             `json:"gold"`
	Level            int             `json:"level"`
	XP               int             `json:"xp"`
	XPNext           int             `json:"xpNext"`
	Streak           int             `json:"streak"`
	Board            []*TftUnit      `json:"board"`
	Bench            []*TftUnit      `json:"bench"`
	Shop             []*TftShopOffer `json:"shop"`
	Synergy           SynergyProfile  `json:"-"`
	ActiveSynergies   []ActiveSynergy `json:"activeSynergies"`
	BoardPower        int             `json:"boardPower"`
	Augments          []AugmentDef    `json:"augments"`
	BonusTags        map[string]int  `json:"-"`
	Ready            bool            `json:"ready"`
	Eliminated       bool            `json:"eliminated"`
	Rank             int             `json:"rank"`
	RewardDust       int             `json:"rewardDust"`
	RewardScore      int             `json:"rewardScore"`
	RewardSettled    bool            `json:"-"`
	PendingAugChoices []AugmentDef   `json:"-"`
	AugRerolled      bool            `json:"-"`
	SelectedAugID    string          `json:"-"`
}

type TftPair struct {
	ID         string `json:"id"`
	SeatA      int    `json:"seatA"`
	SeatB      int    `json:"seatB"`
	GhostOf    int    `json:"ghostOf"` // -1 if real seatB, else alive seat index mirrored
	Room       *Room  `json:"-"`
	Resolved   bool   `json:"resolved"`
	WinnerSeat int    `json:"winnerSeat"`
	LoserSeat  int    `json:"loserSeat"`
	Damage     int    `json:"damage"`
}

type TftLobby struct {
	ID       string
	Mode     string // free | bounty
	Portal   *MatchPortal
	Stage    int
	Phase    string // augment | prep | combat | finished
	Deadline time.Time
	Seats    [TftMaxPlayers]*TftSeat
	Pairs    []*TftPair
	Catalog  []TftCardDef
	Bank     *QuestionBank
	Rng      *rand.Rand
	Finished bool
	nextSeq  int
	usedQ    map[string]bool
	botActAt time.Time
}

func NewTftLobby(id, mode string, humans []struct{ ID, Name string }, catalog []TftCardDef, bank *QuestionBank, rng *rand.Rand, now time.Time) (*TftLobby, error) {
	if len(catalog) == 0 {
		return nil, fmt.Errorf("empty card catalog")
	}
	if mode != "bounty" {
		mode = "free"
	}
	portal := allPortals[rng.IntN(len(allPortals))]
	l := &TftLobby{
		ID:      id,
		Mode:    mode,
		Portal:  &portal,
		Stage:   1,
		Catalog: catalog,
		Bank:    bank,
		Rng:     rng,
		usedQ:   map[string]bool{},
	}

	botIdx := 0
	for i := 0; i < TftMaxPlayers; i++ {
		var pid, name string
		var isBot bool
		if i < len(humans) {
			pid = humans[i].ID
			name = humans[i].Name
		} else {
			isBot = true
			pid = fmt.Sprintf("tft-bot-%d-%d", i, rng.IntN(100000))
			name = tftBotNames[botIdx%len(tftBotNames)]
			botIdx++
		}
		seat := &TftSeat{
			Index:           i,
			PlayerID:        pid,
			Name:            name,
			IsBot:           isBot,
			HP:              TftStartHP,
			Gold:            TftStartGold,
			Level:           TftStartLevel,
			XPNext:          tftXPTable[TftStartLevel],
			Board:           []*TftUnit{},
			Bench:           []*TftUnit{},
			Shop:            []*TftShopOffer{},
			ActiveSynergies: []ActiveSynergy{},
			Augments:        []AugmentDef{},
			BonusTags:       map[string]int{},
		}
		l.rollShopForSeat(seat)
		// Deal 1 starter 1-cost unit onto board so every player begins with an active board
		starter := l.pickCatalogByMaxCost(1)
		unit := l.newUnit(starter)
		seat.Board = append(seat.Board, unit)
		l.recomputeSeatSynergy(seat)
		l.Seats[i] = seat
	}

	l.startAugmentOrPrep(now)
	return l, nil
}

func (l *TftLobby) newUnit(def TftCardDef) *TftUnit {
	l.nextSeq++
	return &TftUnit{
		InstanceID: fmt.Sprintf("u-%d", l.nextSeq),
		CardDefID:  def.ID,
		Name:       def.Name,
		Rarity:     def.Rarity,
		Cost:       def.Cost,
		Star:       1,
		Power:      TftUnitPower(def.Rarity, 1),
		Tags:       append([]string(nil), def.Tags...),
	}
}

func (l *TftLobby) pickCatalogByMaxCost(maxCost int) TftCardDef {
	var pool []TftCardDef
	for _, c := range l.Catalog {
		if c.Cost <= maxCost {
			pool = append(pool, c)
		}
	}
	if len(pool) == 0 {
		pool = l.Catalog
	}
	return pool[l.Rng.IntN(len(pool))]
}

func (l *TftLobby) rollShopForSeat(seat *TftSeat) {
	maxCost := 2
	if seat.Level >= 4 {
		maxCost = 3
	}
	if seat.Level >= 5 {
		maxCost = 4
	}
	offers := make([]*TftShopOffer, 5)
	for i := 0; i < 5; i++ {
		c := l.pickCatalogByMaxCost(maxCost)
		offers[i] = &TftShopOffer{
			CardDefID: c.ID,
			Name:      c.Name,
			Rarity:    c.Rarity,
			Cost:      c.Cost,
			Tags:      append([]string(nil), c.Tags...),
		}
	}
	seat.Shop = offers
}

func (l *TftLobby) recomputeSeatSynergy(seat *TftSeat) {
	var tagRows [][]string
	totalPower := 0
	for _, u := range seat.Board {
		if u.Power <= 0 {
			u.Power = TftUnitPower(u.Rarity, u.Star)
		}
		totalPower += u.Power
		// 2★ contributes 1 extra tag count to its primary origin, 3★ contributes 2
		tagRows = append(tagRows, u.Tags)
		if u.Star >= 2 && len(u.Tags) > 0 {
			for k := 1; k < u.Star; k++ {
				tagRows = append(tagRows, []string{u.Tags[0]})
			}
		}
	}
	seat.BoardPower = totalPower
	seat.Synergy = EvaluateSynergies(tagRows, seat.BonusTags)
	if seat.Synergy.Active == nil {
		seat.ActiveSynergies = []ActiveSynergy{}
	} else {
		seat.ActiveSynergies = seat.Synergy.Active
	}
}

func (l *TftLobby) startAugmentOrPrep(now time.Time) {
	if l.Stage == 1 || l.Stage == 3 || l.Stage == 5 {
		tier := "silver"
		if l.Stage == 3 {
			tier = "gold"
		} else if l.Stage == 5 {
			tier = "prismatic"
		}
		if l.Portal != nil && l.Portal.ID == "prismatic_night" {
			if l.Stage == 1 {
				tier = "gold"
			} else {
				tier = "prismatic"
			}
		}
		for _, s := range l.Seats {
			if s.Eliminated {
				continue
			}
			owned := map[string]bool{}
			for _, a := range s.Augments {
				owned[a.ID] = true
			}
			s.PendingAugChoices = DealAugmentChoices(tier, owned, l.Rng)
			s.AugRerolled = false
			s.SelectedAugID = ""
		}
		l.Phase = "augment"
		l.Deadline = now.Add(TftAugSeconds * time.Second)
		l.botActAt = now.Add(1500 * time.Millisecond)
		return
	}
	l.enterPrep(now)
}

func (l *TftLobby) enterPrep(now time.Time) {
	l.Phase = "prep"
	l.Deadline = now.Add(TftPrepSeconds * time.Second)
	l.botActAt = now.Add(2 * time.Second)
	for _, s := range l.Seats {
		if s.Eliminated {
			continue
		}
		s.Ready = s.IsBot
		l.rollShopForSeat(s)
	}
}

func (l *TftLobby) SeatIndex(playerID string) int {
	for i, s := range l.Seats {
		if s != nil && s.PlayerID == playerID {
			return i
		}
	}
	return -1
}

func (l *TftLobby) BuyOffer(seatIdx, offerIdx int) error {
	if l.Phase != "prep" {
		return fmt.Errorf("当前不在备战阶段")
	}
	s := l.Seats[seatIdx]
	if s == nil || s.Eliminated {
		return fmt.Errorf("已淘汰")
	}
	if offerIdx < 0 || offerIdx >= len(s.Shop) {
		return fmt.Errorf("无效商店槽位")
	}
	offer := s.Shop[offerIdx]
	if offer.Bought {
		return fmt.Errorf("该卡牌已购买")
	}
	if s.Gold < offer.Cost {
		return fmt.Errorf("金币不足")
	}
	// Check if purchase can merge immediately even if board+bench are full
	canMerge := l.countStarMatches(s, offer.CardDefID, 1) >= 2
	if !canMerge && len(s.Board) >= s.Level && len(s.Bench) >= TftBenchCap {
		return fmt.Errorf("备战席已满，请先出售卡牌或升级人口")
	}
	s.Gold -= offer.Cost
	offer.Bought = true
	unit := l.newUnit(TftCardDef{
		ID:     offer.CardDefID,
		Name:   offer.Name,
		Rarity: offer.Rarity,
		Cost:   offer.Cost,
		Tags:   offer.Tags,
	})
	if len(s.Board) < s.Level {
		s.Board = append(s.Board, unit)
	} else {
		s.Bench = append(s.Bench, unit)
	}
	l.tryAutoMerge(s, unit.CardDefID)
	l.recomputeSeatSynergy(s)
	return nil
}

func (l *TftLobby) countStarMatches(s *TftSeat, cardDefID string, star int) int {
	c := 0
	for _, u := range s.Board {
		if u.CardDefID == cardDefID && u.Star == star {
			c++
		}
	}
	for _, u := range s.Bench {
		if u.CardDefID == cardDefID && u.Star == star {
			c++
		}
	}
	return c
}

func (l *TftLobby) tryAutoMerge(s *TftSeat, cardDefID string) {
	for star := 1; star <= 2; star++ {
		for l.countStarMatches(s, cardDefID, star) >= 3 {
			var keptOnBoard bool
			var template *TftUnit
			removed := 0
			nextBoard := s.Board[:0]
			for _, u := range s.Board {
				if removed < 3 && u.CardDefID == cardDefID && u.Star == star {
					if template == nil {
						template = u
					}
					keptOnBoard = true
					removed++
					continue
				}
				nextBoard = append(nextBoard, u)
			}
			s.Board = nextBoard

			nextBench := s.Bench[:0]
			for _, u := range s.Bench {
				if removed < 3 && u.CardDefID == cardDefID && u.Star == star {
					if template == nil {
						template = u
					}
					removed++
					continue
				}
				nextBench = append(nextBench, u)
			}
			s.Bench = nextBench

			if template == nil {
				break
			}
			upgraded := &TftUnit{
				InstanceID: template.InstanceID,
				CardDefID:  template.CardDefID,
				Name:       template.Name,
				Rarity:     template.Rarity,
				Cost:       template.Cost,
				Star:       star + 1,
				Power:      TftUnitPower(template.Rarity, star+1),
				Tags:       template.Tags,
			}
			if keptOnBoard || len(s.Board) < s.Level {
				s.Board = append(s.Board, upgraded)
			} else {
				s.Bench = append(s.Bench, upgraded)
			}
		}
	}
}

func (l *TftLobby) SellUnit(seatIdx int, instanceID string) error {
	if l.Phase != "prep" {
		return fmt.Errorf("当前不在备战阶段")
	}
	s := l.Seats[seatIdx]
	if s == nil || s.Eliminated {
		return fmt.Errorf("已淘汰")
	}
	for i, u := range s.Board {
		if u.InstanceID == instanceID {
			if len(s.Board) <= 1 && len(s.Bench) == 0 {
				return fmt.Errorf("至少保留 1 张出战卡牌")
			}
			s.Board = append(s.Board[:i], s.Board[i+1:]...)
			s.Gold += u.Cost * u.Star
			l.recomputeSeatSynergy(s)
			return nil
		}
	}
	for i, u := range s.Bench {
		if u.InstanceID == instanceID {
			s.Bench = append(s.Bench[:i], s.Bench[i+1:]...)
			s.Gold += u.Cost * u.Star
			return nil
		}
	}
	return fmt.Errorf("未找到该卡牌")
}

func (l *TftLobby) RerollShop(seatIdx int) error {
	if l.Phase != "prep" {
		return fmt.Errorf("当前不在备战阶段")
	}
	s := l.Seats[seatIdx]
	if s == nil || s.Eliminated {
		return fmt.Errorf("已淘汰")
	}
	if s.Gold < TftRerollCost {
		return fmt.Errorf("金币不足（D牌需 2 金币）")
	}
	s.Gold -= TftRerollCost
	l.rollShopForSeat(s)
	return nil
}

func (l *TftLobby) BuyXP(seatIdx int) error {
	if l.Phase != "prep" {
		return fmt.Errorf("当前不在备战阶段")
	}
	s := l.Seats[seatIdx]
	if s == nil || s.Eliminated {
		return fmt.Errorf("已淘汰")
	}
	if s.Level >= TftMaxLevel {
		return fmt.Errorf("已达最高人口 %d", TftMaxLevel)
	}
	if s.Gold < TftLevelCost {
		return fmt.Errorf("金币不足（升级需 4 金币）")
	}
	s.Gold -= TftLevelCost
	s.XP += TftLevelXP
	for s.Level < TftMaxLevel && s.XP >= s.XPNext {
		s.XP -= s.XPNext
		s.Level++
		s.XPNext = tftXPTable[s.Level]
	}
	return nil
}

func (l *TftLobby) ToggleUnit(seatIdx int, instanceID string) error {
	if l.Phase != "prep" {
		return fmt.Errorf("当前不在备战阶段")
	}
	s := l.Seats[seatIdx]
	if s == nil || s.Eliminated {
		return fmt.Errorf("已淘汰")
	}
	for i, u := range s.Board {
		if u.InstanceID == instanceID {
			if len(s.Bench) >= TftBenchCap {
				return fmt.Errorf("备战席已满")
			}
			s.Board = append(s.Board[:i], s.Board[i+1:]...)
			s.Bench = append(s.Bench, u)
			l.recomputeSeatSynergy(s)
			return nil
		}
	}
	for i, u := range s.Bench {
		if u.InstanceID == instanceID {
			if len(s.Board) >= s.Level {
				return fmt.Errorf("出战人口已满 (%d/%d)，请先升级或下阵其他卡牌", len(s.Board), s.Level)
			}
			s.Bench = append(s.Bench[:i], s.Bench[i+1:]...)
			s.Board = append(s.Board, u)
			l.recomputeSeatSynergy(s)
			return nil
		}
	}
	return fmt.Errorf("未找到卡牌")
}

func (l *TftLobby) SetReady(seatIdx int) {
	s := l.Seats[seatIdx]
	if s != nil && !s.Eliminated {
		s.Ready = true
	}
}

func (l *TftLobby) SelectAugment(seatIdx int, augID string) error {
	if l.Phase != "augment" {
		return fmt.Errorf("当前不在海克斯选择阶段")
	}
	s := l.Seats[seatIdx]
	if s == nil || s.Eliminated || s.SelectedAugID != "" {
		return fmt.Errorf("无法选择")
	}
	for _, c := range s.PendingAugChoices {
		if c.ID == augID {
			s.SelectedAugID = augID
			s.Augments = append(s.Augments, c)
			l.applySeatAugment(s, augID)
			return nil
		}
	}
	return fmt.Errorf("海克斯不在候选中")
}

func (l *TftLobby) RerollAugment(seatIdx int) error {
	if l.Phase != "augment" {
		return fmt.Errorf("当前不在海克斯选择阶段")
	}
	s := l.Seats[seatIdx]
	if s == nil || s.Eliminated || s.AugRerolled || s.SelectedAugID != "" || len(s.PendingAugChoices) == 0 {
		return fmt.Errorf("无法刷新海克斯")
	}
	tier := s.PendingAugChoices[0].Tier
	owned := map[string]bool{}
	for _, a := range s.Augments {
		owned[a.ID] = true
	}
	for _, a := range s.PendingAugChoices {
		owned[a.ID] = true
	}
	s.PendingAugChoices = DealAugmentChoices(tier, owned, l.Rng)
	s.AugRerolled = true
	return nil
}

func (l *TftLobby) applySeatAugment(s *TftSeat, augID string) {
	switch augID {
	case "linshi_yuanjun":
		tag := highestSeatTag(s)
		s.BonusTags[tag]++
		l.recomputeSeatSynergy(s)
	case "quanneng_jiban":
		seen := map[string]bool{}
		for _, u := range s.Board {
			for _, t := range u.Tags {
				if !seen[t] {
					s.BonusTags[t]++
					seen[t] = true
				}
			}
		}
		l.recomputeSeatSynergy(s)
	case "wenzhang_crown":
		tag := highestSeatTag(s)
		s.BonusTags[tag] += 2
		l.recomputeSeatSynergy(s)
	}
}

func highestSeatTag(s *TftSeat) string {
	counts := map[string]int{}
	for _, u := range s.Board {
		for _, t := range u.Tags {
			counts[t]++
		}
	}
	for k, v := range s.BonusTags {
		counts[k] += v
	}
	best := "sanfang"
	bestCnt := -1
	for k, v := range counts {
		if v > bestCnt {
			best = k
			bestCnt = v
		}
	}
	return best
}

func (l *TftLobby) startCombat(now time.Time) {
	var alive []int
	for i, s := range l.Seats {
		if !s.Eliminated {
			alive = append(alive, i)
		}
	}
	l.Rng.Shuffle(len(alive), func(i, j int) { alive[i], alive[j] = alive[j], alive[i] })

	l.Pairs = nil
	rules := RuleSet{
		QuestionSeconds:    12,
		QuestionsPerPlayer: 2,
		MaxRounds:          1,
		PreferredPercent:   50,
		Reveal:             1400 * time.Millisecond,
		RoundBreak:         800 * time.Millisecond,
		MatchStart:         800 * time.Millisecond,
		AugmentSeconds:     0,
	}

	for i := 0; i < len(alive); i += 2 {
		idxA := alive[i]
		var idxB int
		ghostOf := -1
		if i+1 < len(alive) {
			idxB = alive[i+1]
		} else {
			// Odd number of alive seats: clone a random other alive seat as Ghost Mirror
			ghostOf = alive[l.Rng.IntN(len(alive)-1)]
			idxB = ghostOf
		}
		pA := l.buildCombatPlayer(l.Seats[idxA], false)
		pB := l.buildCombatPlayer(l.Seats[idxB], ghostOf >= 0)
		pairID := fmt.Sprintf("%s-s%d-p%d", l.ID, l.Stage, i/2)
		room, err := NewRoom(pairID, rules, l.Bank, [2]*Player{pA, pB}, l.Rng.IntN(2), l.Rng, now, l.usedQ)
		if err != nil {
			continue
		}
		room.Portal = l.Portal
		for _, a := range l.Seats[idxA].Augments {
			room.applyAugmentToPlayer(0, a.ID)
		}
		for _, a := range l.Seats[idxB].Augments {
			room.applyAugmentToPlayer(1, a.ID)
		}
		l.Pairs = append(l.Pairs, &TftPair{
			ID:         pairID,
			SeatA:      idxA,
			SeatB:      idxB,
			GhostOf:    ghostOf,
			Room:       room,
			WinnerSeat: -1,
			LoserSeat:  -1,
		})
	}
	l.Phase = "combat"
	l.Deadline = now.Add(75 * time.Second)
}

func (l *TftLobby) buildCombatPlayer(seat *TftSeat, isGhost bool) *Player {
	var tags [][]string
	starScoreBonus := 0
	openingScore := 0
	flatCorrectBonus := 0
	critBonus := 0.0
	bonusShields := 0
	bonusForgives := 0
	bonusBreak := 0
	bonusSwap := 0
	bonusWager := 0
	bonusSabotage := 0
	srCount := 0

	for _, u := range seat.Board {
		tags = append(tags, u.Tags)
		// Star-up impact: 2★ and 3★ provide clear numerical & tactical spikes
		if u.Star == 2 {
			starScoreBonus += 2
			openingScore += 3
			flatCorrectBonus += 1
			if bonusBreak < 2 {
				bonusBreak++
			}
		} else if u.Star >= 3 {
			starScoreBonus += 4
			openingScore += 8
			flatCorrectBonus += 2
			critBonus += 0.25
			bonusShields++
			bonusWager++
			bonusSwap++
		}
		// High-rarity passives: SR / SSR / UR feel decisively stronger
		switch u.Rarity {
		case "SR":
			openingScore += 2
			if srCount < 2 {
				bonusBreak++
				bonusSwap++
				srCount++
			}
		case "SSR":
			openingScore += 5
			critBonus += 0.15
			bonusShields++
		case "UR":
			openingScore += 10
			critBonus += 0.20
			bonusForgives++
			bonusWager++
			bonusSabotage++
		}
	}
	id := seat.PlayerID
	name := seat.Name
	if isGhost {
		id = seat.PlayerID + "-ghost"
		name = seat.Name + "·幻影"
	}
	p := &Player{
		ID:            id,
		Name:          name,
		Category:      "folk",
		CategoryLabel: "闽都风俗",
		LoadoutTags:   tags,
		BonusTags:     seat.BonusTags,
	}
	p.Synergy = EvaluateSynergies(tags, seat.BonusTags)
	p.Synergy.FoodFlatBonus += flatCorrectBonus
	p.Synergy.CritChance += critBonus
	if p.Synergy.CritChance > 0.75 {
		p.Synergy.CritChance = 0.75
	}
	p.Score += openingScore
	if p.Synergy.ArtisanStarBonus {
		p.Score += starScoreBonus
	}
	p.NegativeShields = p.Synergy.NegativeShields + bonusShields
	p.BreakCharges = p.Synergy.BreakCharges + bonusBreak
	p.SwapCharges = p.Synergy.SwapCharges + bonusSwap
	p.WagerCharges = 1 + p.Synergy.WagerCharges + bonusWager
	p.SabotageCharges = 1 + p.Synergy.SabotageCharges + bonusSabotage
	p.WrongForgives = p.Synergy.WrongForgives + bonusForgives
	p.OracleElims = p.Synergy.OracleAutoElims
	return p
}

func (l *TftLobby) pairForSeat(seatIdx int) (*TftPair, int) {
	for _, pair := range l.Pairs {
		if pair.SeatA == seatIdx {
			return pair, 0
		}
		if pair.GhostOf < 0 && pair.SeatB == seatIdx {
			return pair, 1
		}
	}
	return nil, -1
}

func (l *TftLobby) AnswerCombat(seatIdx int, questionID string, option int, now time.Time) error {
	if l.Phase != "combat" {
		return fmt.Errorf("当前不在对战阶段")
	}
	pair, pIdx := l.pairForSeat(seatIdx)
	if pair == nil || pair.Room == nil {
		return fmt.Errorf("未找到本阶段对手")
	}
	return pair.Room.Answer(pIdx, questionID, option, now)
}

func (l *TftLobby) UseCombatSkill(seatIdx int, skill string, now time.Time) error {
	if l.Phase != "combat" {
		return fmt.Errorf("当前不在对战阶段")
	}
	pair, pIdx := l.pairForSeat(seatIdx)
	if pair == nil || pair.Room == nil {
		return fmt.Errorf("未找到本阶段对手")
	}
	return pair.Room.UseSkill(pIdx, skill, now)
}

// Tick advances augment, prep, combat, AI decisions, eliminations, and stage transitions.
func (l *TftLobby) Tick(now time.Time) (changed bool, newlyEliminated []int, finished bool) {
	if l.Finished {
		return false, nil, false
	}

	switch l.Phase {
	case "augment":
		allPicked := true
		for _, s := range l.Seats {
			if s.Eliminated {
				continue
			}
			if s.IsBot && s.SelectedAugID == "" && !now.Before(l.botActAt) && len(s.PendingAugChoices) > 0 {
				_ = l.SelectAugment(s.Index, s.PendingAugChoices[l.Rng.IntN(len(s.PendingAugChoices))].ID)
				changed = true
			}
			if s.SelectedAugID == "" {
				allPicked = false
			}
		}
		if allPicked || !now.Before(l.Deadline) {
			for _, s := range l.Seats {
				if !s.Eliminated && s.SelectedAugID == "" && len(s.PendingAugChoices) > 0 {
					_ = l.SelectAugment(s.Index, s.PendingAugChoices[0].ID)
				}
			}
			l.enterPrep(now)
			changed = true
		}

	case "prep":
		if !now.Before(l.botActAt) {
			for _, s := range l.Seats {
				if s.Eliminated || !s.IsBot || s.Ready {
					continue
				}
				l.runBotPrep(s)
				s.Ready = true
				changed = true
			}
		}
		allReady := true
		for _, s := range l.Seats {
			if !s.Eliminated && !s.Ready {
				allReady = false
				break
			}
		}
		if allReady || !now.Before(l.Deadline) {
			l.startCombat(now)
			changed = true
		}

	case "combat":
		allResolved := true
		for _, pair := range l.Pairs {
			if pair.Resolved || pair.Room == nil {
				continue
			}
			if pair.Room.Tick(now) {
				changed = true
			}
			// Drive AI or Ghost Mirror turns
			if !pair.Room.Finished && pair.Room.Phase == PhaseQuestion && pair.Room.Current != nil {
				q := pair.Room.Current
				if q.Selected == nil && now.Sub(q.AskedAt) >= 1600*time.Millisecond {
					turnSeat := pair.SeatA
					isBotOrGhost := l.Seats[pair.SeatA].IsBot
					if q.Turn == 1 {
						turnSeat = pair.SeatB
						isBotOrGhost = pair.GhostOf >= 0 || l.Seats[pair.SeatB].IsBot
					}
					if isBotOrGhost {
						opt := q.Question.Answer
						if l.Rng.IntN(100) >= 65 {
							opt = (opt + 1 + l.Rng.IntN(3)) % 4
						}
						_ = pair.Room.Answer(q.Turn, q.Question.ID, opt, now)
						changed = true
					}
					_ = turnSeat
				}
			}
			if pair.Room.Finished {
				elims := l.resolvePair(pair)
				newlyEliminated = append(newlyEliminated, elims...)
				changed = true
			} else {
				allResolved = false
			}
		}
		if allResolved || !now.Before(l.Deadline) {
			for _, pair := range l.Pairs {
				if !pair.Resolved {
					if pair.Room != nil && !pair.Room.Finished {
						pair.Room.finishRound(now)
						pair.Room.Finished = true
					}
					elims := l.resolvePair(pair)
					newlyEliminated = append(newlyEliminated, elims...)
				}
			}
			// Check if <= 1 alive
			var alive []*TftSeat
			for _, s := range l.Seats {
				if !s.Eliminated {
					alive = append(alive, s)
				}
			}
			if len(alive) <= 1 {
				if len(alive) == 1 {
					alive[0].Rank = 1
					l.assignSeatRewards(alive[0])
				}
				l.Phase = "finished"
				l.Finished = true
				return true, newlyEliminated, true
			}
			// Advance to next stage & distribute TFT economy
			l.Stage++
			for _, s := range alive {
				interest := s.Gold / 10
				if interest > s.Synergy.MaxInterestCap {
					interest = s.Synergy.MaxInterestCap
				}
				streakBonus := 0
				absStreak := s.Streak
				if absStreak < 0 {
					absStreak = -absStreak
				}
				if absStreak >= 5 {
					streakBonus = 3
				} else if absStreak >= 3 {
					streakBonus = 2
				} else if absStreak >= 2 {
					streakBonus = 1
				}
				s.Gold += 5 + interest + streakBonus + s.Synergy.ExtraGoldPerStage
			}
			l.startAugmentOrPrep(now)
			changed = true
		}
	}
	return changed, newlyEliminated, l.Finished
}

func (l *TftLobby) runBotPrep(s *TftSeat) {
	if s.Gold >= TftLevelCost && s.Level < 6 && len(s.Board) >= s.Level {
		_ = l.BuyXP(s.Index)
	}
	for i := range s.Shop {
		if !s.Shop[i].Bought && s.Gold >= s.Shop[i].Cost {
			_ = l.BuyOffer(s.Index, i)
		}
	}
}

func (l *TftLobby) resolvePair(pair *TftPair) []int {
	if pair.Resolved {
		return nil
	}
	pair.Resolved = true
	if pair.Room == nil {
		return nil
	}
	s0 := pair.Room.Players[0].Score
	s1 := pair.Room.Players[1].Score
	var elims []int

	applyLoss := func(loserIdx int, winnerIdx int, gap int) {
		seat := l.Seats[loserIdx]
		if seat.Eliminated {
			return
		}
		if seat.Streak > 0 {
			seat.Streak = -1
		} else {
			seat.Streak--
		}
		pressure := 0
		if winnerIdx >= 0 && winnerIdx < len(l.Seats) && l.Seats[winnerIdx] != nil {
			for _, u := range l.Seats[winnerIdx].Board {
				if u.Star >= 3 {
					pressure += 4
				}
				if u.Rarity == "SSR" {
					pressure += 2
				} else if u.Rarity == "UR" {
					pressure += 3
				}
			}
		}
		dmg := 8 + l.Stage*2 + gap/4 + pressure - seat.Synergy.DamageReduction
		if dmg < 3 {
			dmg = 3
		}
		pair.LoserSeat = loserIdx
		pair.Damage = dmg
		seat.HP -= dmg
		if seat.HP <= 0 {
			seat.HP = 0
			seat.Eliminated = true
			aliveAfter := 0
			for _, st := range l.Seats {
				if !st.Eliminated {
					aliveAfter++
				}
			}
			seat.Rank = aliveAfter + 1
			l.assignSeatRewards(seat)
			elims = append(elims, loserIdx)
		}
	}

	applyWin := func(winnerIdx int) {
		seat := l.Seats[winnerIdx]
		if seat.Streak < 0 {
			seat.Streak = 1
		} else {
			seat.Streak++
		}
		seat.Gold++
		pair.WinnerSeat = winnerIdx
	}

	if s0 > s1 {
		applyWin(pair.SeatA)
		if pair.GhostOf < 0 {
			applyLoss(pair.SeatB, pair.SeatA, s0-s1)
		}
	} else if s1 > s0 {
		if pair.GhostOf < 0 {
			applyWin(pair.SeatB)
		}
		applyLoss(pair.SeatA, pair.SeatB, s1-s0)
	} else {
		// Draw: both take minor chip damage (only real seats)
		applyLoss(pair.SeatA, -1, 0)
		if pair.GhostOf < 0 {
			applyLoss(pair.SeatB, -1, 0)
		}
	}
	return elims
}

// Surrender immediately eliminates the player at seatIdx, assigns their
// authoritative rank & rewards based on remaining alive seats, resolves any
// active combat pair in favor of the opponent, and finishes the lobby if <= 1
// player remains alive.
func (l *TftLobby) Surrender(seatIdx int, now time.Time) ([]int, bool, error) {
	if seatIdx < 0 || seatIdx >= len(l.Seats) {
		return nil, false, fmt.Errorf("无效席位")
	}
	if l.Finished {
		return nil, true, fmt.Errorf("对局已结束")
	}
	seat := l.Seats[seatIdx]
	if seat == nil || seat.Eliminated {
		return nil, false, fmt.Errorf("你已被淘汰")
	}

	aliveBefore := 0
	for _, st := range l.Seats {
		if st != nil && !st.Eliminated {
			aliveBefore++
		}
	}

	seat.HP = 0
	seat.Eliminated = true
	seat.Ready = true
	seat.Rank = aliveBefore
	l.assignSeatRewards(seat)
	newlyEliminated := []int{seatIdx}

	if l.Phase == "combat" {
		for _, pair := range l.Pairs {
			if pair == nil || pair.Resolved {
				continue
			}
			if pair.SeatA != seatIdx && (pair.GhostOf >= 0 || pair.SeatB != seatIdx) {
				continue
			}
			pair.Resolved = true
			if pair.Room != nil && !pair.Room.Finished {
				oppSlot := 1
				oppSeatIdx := pair.SeatB
				if pair.SeatB == seatIdx {
					oppSlot = 0
					oppSeatIdx = pair.SeatA
				}
				pair.Room.Winner = &oppSlot
				pair.Room.EndReason = "forfeit"
				pair.Room.Current = nil
				pair.Room.Phase = PhaseMatchEnd
				pair.Room.Finished = true
				if pair.GhostOf < 0 || oppSeatIdx == pair.SeatA {
					opp := l.Seats[oppSeatIdx]
					if opp != nil && !opp.Eliminated {
						if opp.Streak < 0 {
							opp.Streak = 1
						} else {
							opp.Streak++
						}
						opp.Gold++
						pair.WinnerSeat = oppSeatIdx
					}
				}
				pair.LoserSeat = seatIdx
			}
		}
	}

	var alive []*TftSeat
	for _, st := range l.Seats {
		if st != nil && !st.Eliminated {
			alive = append(alive, st)
		}
	}
	if len(alive) <= 1 {
		if len(alive) == 1 {
			alive[0].Rank = 1
			l.assignSeatRewards(alive[0])
		}
		l.Phase = "finished"
		l.Finished = true
		return newlyEliminated, true, nil
	}
	_ = now
	return newlyEliminated, false, nil
}

func (l *TftLobby) assignSeatRewards(seat *TftSeat) {
	if seat.RewardSettled {
		return
	}
	seat.RewardSettled = true
	scoreTable := map[int]int{1: 100, 2: 75, 3: 55, 4: 40, 5: 25, 6: 15, 7: 10, 8: 5}
	seat.RewardScore = scoreTable[seat.Rank]
	if l.Mode == "bounty" {
		bountyTable := map[int]int{1: 180, 2: 100, 3: 80, 4: 40}
		seat.RewardDust = bountyTable[seat.Rank]
	} else {
		freeTable := map[int]int{1: 60, 2: 45, 3: 35, 4: 25, 5: 10, 6: 10, 7: 10, 8: 10}
		seat.RewardDust = freeTable[seat.Rank]
	}
}

func (l *TftLobby) Snapshot(youSeat int, now time.Time) map[string]any {
	for _, st := range l.Seats {
		if st == nil {
			continue
		}
		if st.Board == nil {
			st.Board = []*TftUnit{}
		}
		if st.Bench == nil {
			st.Bench = []*TftUnit{}
		}
		if st.Shop == nil {
			st.Shop = []*TftShopOffer{}
		}
		if st.ActiveSynergies == nil {
			st.ActiveSynergies = []ActiveSynergy{}
		}
		if st.Augments == nil {
			st.Augments = []AugmentDef{}
		}
	}
	out := map[string]any{
		"matchId":   l.ID,
		"mode":      l.Mode,
		"portal":    l.Portal,
		"stage":     l.Stage,
		"phase":     l.Phase,
		"deadline":  l.Deadline.UnixMilli(),
		"serverNow": now.UnixMilli(),
		"youSeat":   youSeat,
		"seats":     l.Seats,
		"finished":  l.Finished,
	}
	if youSeat >= 0 && youSeat < TftMaxPlayers {
		me := l.Seats[youSeat]
		out["me"] = me
		if len(me.PendingAugChoices) > 0 && me.SelectedAugID == "" && l.Phase == "augment" {
			out["augment"] = map[string]any{
				"choices":  me.PendingAugChoices,
				"rerolled": me.AugRerolled,
				"tier":     me.PendingAugChoices[0].Tier,
			}
		}
		if l.Phase == "combat" {
			if pair, pIdx := l.pairForSeat(youSeat); pair != nil && pair.Room != nil {
				out["combat"] = map[string]any{
					"pairId":  pair.ID,
					"ghostOf": pair.GhostOf,
					"room":    pair.Room.Snapshot(pIdx, now),
				}
			}
		}
	}
	return out
}
