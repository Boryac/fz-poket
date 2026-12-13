package battle

import "math/rand/v2"

// AugmentDef defines one roguelike augment ("海克斯 / 锦囊妙计").
type AugmentDef struct {
	ID   string `json:"id"`
	Name string `json:"name"`
	Tier string `json:"tier"` // silver | gold | prismatic
	Desc string `json:"desc"`
}

var silverAugments = []AugmentDef{
	{ID: "chaguan", Name: "茶馆慢品", Tier: "silver", Desc: "每题思考时间 +3 秒"},
	{ID: "wengu", Name: "温故知新", Tier: "silver", Desc: "立即获得 1 次「破局」排错技能"},
	{ID: "wenzha", Name: "稳扎稳打", Tier: "silver", Desc: "答错不断连击（连击上限锁为3）"},
	{ID: "fangxiang_guide", Name: "坊巷导游", Tier: "silver", Desc: "擅长分类题答对额外 +2 分"},
	{ID: "fengxionghuaji", Name: "逢凶化吉", Tier: "silver", Desc: "免疫1次负面事件或干扰并+3分"},
	{ID: "jifeng", Name: "疾风快答", Tier: "silver", Desc: "5秒内答对额外 +3 分"},
	{ID: "houji", Name: "厚积薄发", Tier: "silver", Desc: "己方最后3题答对额外 +4 分"},
	{ID: "linshi_yuanjun", Name: "纹章·临时援军", Tier: "silver", Desc: "阵型最高计数标签 +1（助力凑高阶羁绊）"},
	{ID: "jiehua", Name: "借花献佛", Tier: "silver", Desc: "对手每次答错，己方 +2 分"},
	{ID: "dingxinwan", Name: "定心丸", Tier: "silver", Desc: "本局首次答错返还 +5 分"},
}

var goldAugments = []AugmentDef{
	{ID: "beishui", Name: "背水一战", Tier: "gold", Desc: "每题限时 -4 秒，答对额外 +6 分"},
	{ID: "guzhu", Name: "孤注一掷", Tier: "gold", Desc: "答对 +5 分，答错扣 3 分"},
	{ID: "jiban_gongming", Name: "羁绊共鸣", Tier: "gold", Desc: "每激活1个羁绊/合鸣，答对+2分(上限+8)"},
	{ID: "tianming", Name: "天命所归", Tier: "gold", Desc: "接下来2道己方题自动排除1个错项"},
	{ID: "nifeng", Name: "逆风翻盘", Tier: "gold", Desc: "落后≥10分时，答对得分×1.5"},
	{ID: "shuangbei_chouma", Name: "双倍筹码", Tier: "gold", Desc: "以≥20分差获胜，结算SR+概率+5%"},
	{ID: "yihua", Name: "移花接木", Tier: "gold", Desc: "获得1次主动「换题」与1次「干扰」技能"},
	{ID: "quanneng_jiban", Name: "纹章·全能之书", Tier: "gold", Desc: "阵型中所有已有标签计数 +1"},
}

var prismaticAugments = []AugmentDef{
	{ID: "wenzhang_crown", Name: "棱彩·纹章之冠", Tier: "prismatic", Desc: "阵型核心标签计数 +2（直冲6棱彩羁绊）并赠1次换题"},
	{ID: "zhuguang_lianhua", Name: "棱彩·珠光莲花", Tier: "prismatic", Desc: "每次答对有 35% 概率触发「文心暴击」得分 ×1.5"},
	{ID: "shengji_lo", Name: "棱彩·升级咯", Tier: "prismatic", Desc: "每激活1个羁绊额外+2分，全题答对基础分+3"},
	{ID: "daixie_zengsu", Name: "棱彩·滚雪球", Tier: "prismatic", Desc: "每轮结束时若领先，下轮开局+6分并赠1次「干扰」"},
	{ID: "pandora_bench", Name: "棱彩·潘多拉锦囊", Tier: "prismatic", Desc: "立即获得「破局」「换题」「加注」「干扰」各+1次"},
	{ID: "zuihou_yibo", Name: "棱彩·最后一搏", Tier: "prismatic", Desc: "本局首次落后≥15分时立刻+12分并赠1次「加注」"},
}

// DealAugmentChoices deals 3 unique augments of the given tier, excluding ownedIDs.
func DealAugmentChoices(tier string, ownedIDs map[string]bool, rng *rand.Rand) []AugmentDef {
	pool := silverAugments
	switch tier {
	case "gold":
		pool = goldAugments
	case "prismatic":
		pool = prismaticAugments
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
	for _, pool := range [][]AugmentDef{silverAugments, goldAugments, prismaticAugments} {
		for _, a := range pool {
			if a.ID == id {
				return a, true
			}
		}
	}
	return AugmentDef{}, false
}
