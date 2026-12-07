package battle

import "math/rand/v2"

// AugmentDef defines one roguelike augment ("锦囊妙计").
type AugmentDef struct {
	ID   string `json:"id"`
	Name string `json:"name"`
	Tier string `json:"tier"` // silver | gold
	Desc string `json:"desc"`
}

var silverAugments = []AugmentDef{
	{ID: "chaguan", Name: "茶馆慢品", Tier: "silver", Desc: "每题思考时间 +3 秒"},
	{ID: "wengu", Name: "温故知新", Tier: "silver", Desc: "立即获得 1 次「破局」排错技能"},
	{ID: "wenzha", Name: "稳扎稳打", Tier: "silver", Desc: "答错不断连击（连击上限锁为3）"},
	{ID: "fangxiang_guide", Name: "坊巷导游", Tier: "silver", Desc: "擅长分类题答对额外 +2 分"},
	{ID: "fengxionghuaji", Name: "逢凶化吉", Tier: "silver", Desc: "免疫1次负面随机事件并+3分"},
	{ID: "jifeng", Name: "疾风快答", Tier: "silver", Desc: "5秒内答对额外 +3 分"},
	{ID: "houji", Name: "厚积薄发", Tier: "silver", Desc: "己方最后3题答对额外 +4 分"},
	{ID: "linshi_yuanjun", Name: "临时援军", Tier: "silver", Desc: "随机1个已有标签计数 +1"},
	{ID: "jiehua", Name: "借花献佛", Tier: "silver", Desc: "对手每次答错，己方 +2 分"},
	{ID: "dingxinwan", Name: "定心丸", Tier: "silver", Desc: "本局首次答错返还 +5 分"},
}

var goldAugments = []AugmentDef{
	{ID: "beishui", Name: "背水一战", Tier: "gold", Desc: "每题限时 -4 秒，答对额外 +6 分"},
	{ID: "guzhu", Name: "孤注一掷", Tier: "gold", Desc: "答对 +5 分，答错扣 3 分"},
	{ID: "jiban_gongming", Name: "羁绊共鸣", Tier: "gold", Desc: "每激活1个羁绊，答对+2分(上限+6)"},
	{ID: "tianming", Name: "天命所归", Tier: "gold", Desc: "接下来2道己方题自动排除1个错项"},
	{ID: "nifeng", Name: "逆风翻盘", Tier: "gold", Desc: "落后≥10分时，答对得分×1.5"},
	{ID: "shuangbei_chouma", Name: "双倍筹码", Tier: "gold", Desc: "以≥20分差获胜，结算SR+概率+5%"},
	{ID: "yihua", Name: "移花接木", Tier: "gold", Desc: "获得1次主动「换题」技能并重置计时"},
	{ID: "quanneng_jiban", Name: "全能羁绊", Tier: "gold", Desc: "阵型中所有已有标签计数 +1"},
}

// DealAugmentChoices deals 3 unique augments of the given tier, excluding ownedIDs.
func DealAugmentChoices(tier string, ownedIDs map[string]bool, rng *rand.Rand) []AugmentDef {
	pool := silverAugments
	if tier == "gold" {
		pool = goldAugments
	}
	var avail []AugmentDef
	for _, a := range pool {
		if !ownedIDs[a.ID] {
			avail = append(avail, a)
		}
	}
	if len(avail) < 3 {
		avail = append([]AugmentDef(nil), pool...)
	}
	rng.Shuffle(len(avail), func(i, j int) { avail[i], avail[j] = avail[j], avail[i] })
	if len(avail) > 3 {
		return avail[:3]
	}
	return avail
}

// FindAugment looks up an augment definition by ID.
func FindAugment(id string) (AugmentDef, bool) {
	for _, a := range silverAugments {
		if a.ID == id {
			return a, true
		}
	}
	for _, a := range goldAugments {
		if a.ID == id {
			return a, true
		}
	}
	return AugmentDef{}, false
}
