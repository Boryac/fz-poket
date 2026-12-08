package api

import (
	"embed"
	"encoding/json"
	"sync"

	"fzd/internal/store"
)

//go:embed content/cards.json content/pois.json content/volumes.json content/sets.json content/odds.json content/shop.json content/story.json
var contentFS embed.FS

type CardDef struct {
	ID        string   `json:"id"`
	Name      string   `json:"name"`
	Rarity    string   `json:"rarity"`
	PoiID     string   `json:"poiId"`
	VolumeID  string   `json:"volumeId"`
	ArtURL    string   `json:"artUrl"`
	Desc      string   `json:"desc"`
	Story     string   `json:"story,omitempty"`
	Culture   string   `json:"culture,omitempty"`
	Knowledge []string `json:"knowledge,omitempty"`
	Tags      []string `json:"tags"`
	Unlocked  bool     `json:"unlocked"`
}

type PoiDef struct {
	ID         string  `json:"id"`
	Name       string  `json:"name"`
	Level      string  `json:"level"`
	Lat        float64 `json:"lat"`
	Lng        float64 `json:"lng"`
	RadiusM    float64 `json:"radiusM"`
	StaySec    int     `json:"staySec"`
	DailyLimit int     `json:"dailyLimit"`
	PackType   string  `json:"packType"`
	Theme      string  `json:"theme"`
	NeedsScan  bool    `json:"needsScan"`
	VolumeID   string  `json:"volumeId"`
	Address    string  `json:"address"`
	ImageUrl   string  `json:"imageUrl,omitempty"`
}

type VolumeDef struct {
	ID        string `json:"id"`
	Name      string `json:"name"`
	CardCount int    `json:"cardCount"`
	Reward    string `json:"reward"`
}

type SetDef struct {
	ID      string   `json:"id"`
	Name    string   `json:"name"`
	CardIDs []string `json:"cardIds"`
	Reward  string   `json:"reward"`
}

type OddsFile struct {
	ConfigVersion    string                `json:"configVersion"`
	CurrentPool      bool                  `json:"currentPool"`
	CurrentCardCount int                   `json:"currentCardCount"`
	PRDCardCount     int                   `json:"prdCardCount"`
	Packs            map[string]OddsPack   `json:"packs"`
	Economy          OddsEconomy           `json:"economy"`
	Limits           map[string]OddsLimits `json:"limits"`
}

type OddsPity struct {
	R            *int   `json:"r"`
	SR           *int   `json:"sr"`
	SSR          *int   `json:"ssr"`
	UR           *int   `json:"ur"`
	SSRMinRarity string `json:"ssrMinRarity,omitempty"`
}

type OddsPack struct {
	Name            string             `json:"name"`
	Grade           string             `json:"grade,omitempty"`
	CountMin        int                `json:"countMin"`
	CountMax        int                `json:"countMax"`
	MaxRarity       string             `json:"maxRarity,omitempty"`
	Weights         map[string]float64 `json:"weights"`
	Pity            *OddsPity          `json:"pity,omitempty"`
	GuaranteedRPlus bool               `json:"guaranteedRPlus"`
	Pity10Ssr       bool               `json:"pity10Ssr"`
	Note            string             `json:"note"`
}

type OddsEconomy struct {
	DustPerDuplicate      map[string]int `json:"dustPerDuplicate"`
	FragmentsPerDuplicate map[string]int `json:"fragmentsPerDuplicate"`
	FragmentDustRate      int            `json:"fragmentDustRate"`
	DailyDecomposeLimit   int            `json:"dailyDecomposeLimit"`
	ExchangeCost          int            `json:"exchangeCost"`
	SSrDuplicateGoesToSet bool           `json:"ssrDuplicateGoesToSet"`
}

type OddsLimits struct {
	FenceM       map[string]int `json:"fenceM"`
	StaySec      map[string]int `json:"staySec"`
	StayRangeSec struct {
		MinSec int `json:"minSec"`
		MaxSec int `json:"maxSec"`
	} `json:"stayRangeSec"`
	DailyPack    map[string]int `json:"dailyPack"`
	SiteDailyCap int            `json:"siteDailyCap"`
	SpeedKmh     float64        `json:"speedKmh"`
	AccuracyMaxM float64        `json:"accuracyMaxM"`
}

type ShopFile struct {
	ConfigVersion string     `json:"configVersion"`
	Items         []ShopItem `json:"items"`
}

type ShopItem struct {
	ID          string     `json:"id"`
	Name        string     `json:"name"`
	Description string     `json:"description"`
	Price       int        `json:"price"`
	OneTime     bool       `json:"oneTime,omitempty"`
	Effect      ShopEffect `json:"effect"`
	Icon        string     `json:"icon"`
}

type ShopEffect struct {
	Type          string  `json:"type"`
	Multiplier    float64 `json:"multiplier,omitempty"`
	DustBonusPct  int     `json:"dustBonusPct,omitempty"`
	CharacterID   string  `json:"characterId,omitempty"`
	CategoryLabel string  `json:"categoryLabel,omitempty"`
}

// ---------------- 故事模式内容（shared/story.json → content/story.json） ----------------
// 剧本只读，进度与奖励落库；服务端只按本文件的 verify/unlock 白名单校验。

type StoryFile struct {
	Version string     `json:"version"`
	Acts    []StoryAct `json:"acts"`
}

type StoryScene struct {
	Bg   string `json:"bg"`
	Tone string `json:"tone"`
}

type StoryReward struct {
	ID        string `json:"id"`
	Pack      *StoryPackReward `json:"pack,omitempty"`
	Dust      int    `json:"dust,omitempty"`
	Fragments int    `json:"fragments,omitempty"`
	Cards     []string `json:"cards,omitempty"`
}

type StoryPackReward struct {
	PackType string   `json:"packType"`
	PoiID    string   `json:"poiId"`
	Cards    []string `json:"cards"`
}

type StoryBeat struct {
	ID    string `json:"id"`
	Kind  string `json:"kind"`
	Text  string `json:"text"`
	Who   string `json:"who,omitempty"`
	Mood  string `json:"mood,omitempty"`
	Step  string `json:"step,omitempty"`
}

type StoryVerifyParam struct {
	MinCards      int    `json:"minCards,omitempty"`
	CardID        string `json:"cardId,omitempty"`
	MinDuplicates int    `json:"minDuplicates,omitempty"`
}

type StoryStep struct {
	ID          string            `json:"id"`
	Title       string            `json:"title"`
	Hint        string            `json:"hint"`
	Anchor      string            `json:"anchor,omitempty"`
	Route       string            `json:"route,omitempty"`
	Verify      string            `json:"verify"`
	VerifyParam *StoryVerifyParam `json:"verifyParam,omitempty"`
	Optional    bool              `json:"optional,omitempty"`
	Reward      *StoryReward      `json:"reward,omitempty"`
}

type StoryAct struct {
	ID           string        `json:"id"`
	No           int           `json:"no"`
	Title        string        `json:"title"`
	Summary      string        `json:"summary"`
	Scene        StoryScene    `json:"scene"`
	Unlocks      []string      `json:"unlocks"`
	EntryRewards []StoryReward `json:"entryRewards"`
	// CompletionRewards 在一幕全部必做步骤完成后发放（每幕三包），
	// 与入场奖励一样按 reward.id 写 story_grants 幂等标记，重复触发不重复发放。
	CompletionRewards []StoryReward `json:"completionRewards,omitempty"`
	Beats             []StoryBeat   `json:"beats"`
	Steps             []StoryStep   `json:"steps"`
}

// storyIndex 是加载后的只读索引：step id → 定义，act id → 幕定义。
type storyIndex struct {
	file    StoryFile
	acts    map[string]*StoryAct
	actSeq  []*StoryAct
	steps   map[string]*StoryStep
	stepAct map[string]string
}

var storyIdx *storyIndex

// 剧本里出现的点位/卡牌 id 与仓内真实 id 不同名，加载时统一归一化，
// 避免剧情奖励指向不存在的点位或卡面。
var storyIDAliases = map[string]string{
	"poi-sanfang-qixiang":  "poi-sanfang",
	"poi-shangxia-hang":    "poi-shangxiahang",
	"poi-zhongzhou-island": "poi-zhongzhou",
	"card-r-01":            "card-r-01-shoushan-stone",
}

func storyNormID(id string) string {
	if alt, ok := storyIDAliases[id]; ok {
		return alt
	}
	return id
}

// storyIndexFrom 归一化点位/卡牌 id 并建立索引；未知 id 原样保留（由契约测试兜底）。
// 归一化写回 file.Acts 本身，保证 /api/v1/story 返回的也是归一化后的内容。
func storyIndexFrom(file StoryFile) *storyIndex {
	idx := &storyIndex{
		file:    file,
		acts:    make(map[string]*StoryAct, len(file.Acts)),
		steps:   make(map[string]*StoryStep),
		stepAct: make(map[string]string),
	}
	for i := range file.Acts {
		act := &file.Acts[i]
		act.EntryRewards = normalizeStoryRewards(act.EntryRewards)
		if len(act.CompletionRewards) > 0 {
			act.CompletionRewards = normalizeStoryRewards(act.CompletionRewards)
		}
		for j := range act.Steps {
			step := &act.Steps[j]
			if step.Reward != nil {
				step.Reward = normalizeStoryReward(step.Reward)
			}
			idx.steps[step.ID] = step
			idx.stepAct[step.ID] = act.ID
		}
		idx.acts[act.ID] = act
		idx.actSeq = append(idx.actSeq, act)
	}
	return idx
}

func normalizeStoryReward(r *StoryReward) *StoryReward {
	out := *r
	if r.Pack != nil {
		p := *r.Pack
		p.PoiID = storyNormID(p.PoiID)
		cards := make([]string, 0, len(p.Cards))
		for _, id := range p.Cards {
			cards = append(cards, storyNormID(id))
		}
		p.Cards = cards
		out.Pack = &p
	}
	cards := make([]string, 0, len(r.Cards))
	for _, id := range r.Cards {
		cards = append(cards, storyNormID(id))
	}
	out.Cards = cards
	return &out
}

func normalizeStoryRewards(list []StoryReward) []StoryReward {
	out := make([]StoryReward, 0, len(list))
	for i := range list {
		out = append(out, *normalizeStoryReward(&list[i]))
	}
	return out
}

// StoryContent 返回归一化后的剧本全文（供 /api/v1/story 与 bootstrap 使用）。
func StoryContent() StoryFile {
	loadContent()
	return storyIdx.file
}

// StoryActByID / StoryStepByID 供 handler 校验请求。
func StoryActByID(id string) (*StoryAct, bool) {
	loadContent()
	act, ok := storyIdx.acts[id]
	return act, ok
}

func StoryStepByID(id string) (*StoryStep, bool) {
	loadContent()
	step, ok := storyIdx.steps[id]
	return step, ok
}

// StoryUnlocksFor 返回截至某幕（含）的累计解锁集合，按幕顺序单调不减。
func StoryUnlocksFor(actID string) []string {
	loadContent()
	seen := map[string]bool{}
	out := []string{}
	for _, act := range storyIdx.actSeq {
		if act.ID == actID {
			break
		}
		for _, key := range act.Unlocks {
			if !seen[key] {
				seen[key] = true
				out = append(out, key)
			}
		}
	}
	return out
}

// StoryActSeq 返回幕顺序。
func StoryActSeq() []*StoryAct {
	loadContent()
	return storyIdx.actSeq
}

// StoryStepAct 返回 step 所属幕 id。
func StoryStepAct(stepID string) (string, bool) {
	loadContent()
	act, ok := storyIdx.stepAct[stepID]
	return act, ok
}


var (
	contentOnce sync.Once
	cardsByID   map[string]CardDef
	poisByID    map[string]PoiDef
	volumes     []VolumeDef
	sets        []SetDef
	odds        OddsFile
	shop        ShopFile
	story       StoryFile
)

func loadContent() {
	contentOnce.Do(func() {
		cardsByID = indexCards(loadJSON[[]CardDef]("content/cards.json"))
		poisByID = indexPois(loadJSON[[]PoiDef]("content/pois.json"))
		volumes = loadJSON[[]VolumeDef]("content/volumes.json")
		sets = loadJSON[[]SetDef]("content/sets.json")
		odds = loadJSON[OddsFile]("content/odds.json")
		shop = loadJSON[ShopFile]("content/shop.json")
		story = loadJSON[StoryFile]("content/story.json")
		storyIdx = storyIndexFrom(story)
		store.DustValueFn = func(cardDefID string) int {
			def, ok := cardsByID[cardDefID]
			if !ok {
				return 0
			}
			return odds.Economy.DustPerDuplicate[def.Rarity]
		}
		store.FragmentValueFn = func(cardDefID string) int {
			def, ok := cardsByID[cardDefID]
			if !ok {
				return 0
			}
			return odds.Economy.FragmentsPerDuplicate[def.Rarity]
		}
		if odds.Economy.DailyDecomposeLimit > 0 {
			store.DailyDecomposeLimit = odds.Economy.DailyDecomposeLimit
		}
		if odds.Economy.FragmentDustRate > 0 {
			store.FragmentDustRate = odds.Economy.FragmentDustRate
		}
		buildPackCardPools()
	})
}

func indexCards(items []CardDef) map[string]CardDef {
	m := make(map[string]CardDef, len(items))
	for _, c := range items {
		m[c.ID] = c
	}
	return m
}

func indexPois(items []PoiDef) map[string]PoiDef {
	m := make(map[string]PoiDef, len(items))
	for _, p := range items {
		m[p.ID] = p
	}
	return m
}

// loadJSON decodes an embedded JSON file.
func loadJSON[T any](name string) T {
	var v T
	raw, err := contentFS.ReadFile(name)
	if err != nil {
		return v
	}
	_ = json.Unmarshal(raw, &v)
	return v
}
