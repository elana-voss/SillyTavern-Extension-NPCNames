// Where a culture's names are taken from on Wikidata: SOURCES, milestone 10b2's 14 cultures without a list, and
// UNISEX_SOURCES, milestone 15's 35 cultures without an ambiguous human name and, after them, the 8 of its second pass.
// Who a culture's names are taken from: people (a Wikidata pattern on ?p: citizenship P27 or ethnic group
// P172) and names whose language (P407) is the culture's; `lang` is the label language, the script the
// culture holds today (Thai in Thai, Ukrainian in Cyrillic, Mongolian and Nepalese in Latin letters).
// Native American and Mongolian take no surnames (PLAN.md, milestone 3 and 10b2). `strict`: a name enters only where
// its item's label or native label (P1705) in `lang` is that name; the "mul" or English one alone is Ireland's English
// form (Murphy, Jack; 10b2 is for the Gaelic ones, as Ireland's list holds John, Mary, Paul) or Latin's (Julian).
export const SOURCES = {
    hawaiian: { people: ['wdt:P172 wd:Q1283606'], names: ['Q33569'], lang: 'haw' },
    latin: { people: ['wdt:P27 wd:Q1747689', 'wdt:P27 wd:Q17167', 'wdt:P27 wd:Q2277'], lang: 'la', strict: true },
    maori: { people: ['wdt:P172 wd:Q6122670'], names: ['Q36451'], lang: 'mi' },
    mayan: { people: ['wdt:P172 wd:Q45914', 'wdt:P172 wd:Q46998231'], names: ['Q13354'], lang: 'en' },
    mongolian: { people: ['wdt:P27 wd:Q711'], lang: 'en', surnames: false },
    nativeAmerican: { people: ['wdt:P172/wdt:P279* wd:Q49297'], lang: 'en', surnames: false },
    nepalese: { people: ['wdt:P27 wd:Q837'], lang: 'en' },
    romanian: { people: ['wdt:P27 wd:Q218'], names: ['Q7913'], lang: 'ro' },
    swahili: { people: ['wdt:P27 wd:Q924', 'wdt:P27 wd:Q114'], names: ['Q7838'], lang: 'sw' },
    thai: { people: ['wdt:P27 wd:Q869'], lang: 'th' },
    ukrainian: { people: ['wdt:P27 wd:Q212'], lang: 'uk' },
    vietnamese: { people: ['wdt:P27 wd:Q881'], lang: 'vi' },
    yoruba: { people: ['wdt:P172 wd:Q190168'], names: ['Q34311'], lang: 'yo' },
    irishGaelic: { names: ['Q9142'], lang: 'ga', strict: true },
};

const people = (...countries) => countries.map(q => `wdt:P27 wd:${q}`);
// Milestone 15: `people` as above; `languages` are those whose items of the class unisex given name (P31 Q3409032) propose
// a name; `lang` the label language. A 10b2 culture keeps its own people, names and lang, so its stored queries serve.
// `forms`: the label language of the characters a romanised name is written in.
export const UNISEX_SOURCES = {
    albanian: { people: people('Q222', 'Q1246'), languages: ['Q8748'], lang: 'sq' },
    arabic: { people: people('Q851', 'Q79', 'Q1028', 'Q796', 'Q810', 'Q822', 'Q858'), languages: ['Q13955'], lang: 'ar' },
    azerbaijani: { people: people('Q227'), languages: ['Q9292'], lang: 'az' },
    baltic: { people: people('Q37', 'Q211'), languages: ['Q9083', 'Q9078'], lang: 'lt' },
    dutch: { people: people('Q29999', 'Q31'), languages: ['Q7411'], lang: 'nl' },
    estonian: { people: people('Q191'), languages: ['Q9072'], lang: 'et' },
    ethiopian: { people: people('Q115'), languages: ['Q28244'], lang: 'en' },
    fijian: { people: people('Q712'), languages: ['Q33295'], lang: 'en' },
    finnish: { people: people('Q33'), languages: ['Q1412'], lang: 'fi' },
    french: { people: people('Q142'), languages: ['Q150'], lang: 'fr' },
    greek: { people: people('Q41'), languages: ['Q9129', 'Q36510'], lang: 'en' },
    hawaiian: { ...SOURCES.hawaiian, languages: ['Q33569'] },
    hebrew: { people: people('Q801'), languages: ['Q9288'], lang: 'he' },
    hindi: { people: people('Q668'), languages: ['Q1568', 'Q11059', 'Q9610', 'Q58635'], lang: 'en' },
    hungarian: { people: people('Q28'), languages: ['Q9067'], lang: 'hu' },
    indonesian: { people: people('Q252'), languages: ['Q9240', 'Q33549'], lang: 'id' },
    italian: { people: people('Q38'), languages: ['Q652'], lang: 'it' },
    korean: { people: people('Q884'), languages: ['Q9176'], lang: 'ko' },
    latin: { ...SOURCES.latin, languages: ['Q397'] },
    maori: { ...SOURCES.maori, languages: ['Q36451'] },
    mayan: { ...SOURCES.mayan, languages: ['Q13354'] },
    nativeAmerican: { ...SOURCES.nativeAmerican, languages: ['Q13310', 'Q33388'] },
    nepalese: { ...SOURCES.nepalese, languages: ['Q33823'] },
    norwegian: { people: people('Q20'), languages: ['Q9043', 'Q25167', 'Q25164'], lang: 'nb' },
    persian: { people: people('Q794'), languages: ['Q9168'], lang: 'en' },
    romanian: { ...SOURCES.romanian, languages: ['Q7913'] },
    scandinavian: { people: people('Q35', 'Q756617'), languages: ['Q9035'], lang: 'da' },
    serbian: { people: people('Q403'), languages: ['Q9299'], lang: 'en' },
    slavicOther: { people: people('Q213', 'Q214', 'Q219', 'Q224', 'Q215', 'Q225'),
        languages: ['Q9056', 'Q9058', 'Q7918', 'Q6654', 'Q9063', 'Q9303'], lang: 'en' },
    slavicPolish: { people: people('Q36'), languages: ['Q809'], lang: 'pl' },
    slavicRussian: { people: people('Q159', 'Q15180'), languages: ['Q7737'], lang: 'ru' },
    swedish: { people: people('Q34'), languages: ['Q9027'], lang: 'sv' },
    thai: { ...SOURCES.thai, languages: ['Q9217'] },
    turkish: { people: people('Q43'), languages: ['Q256'], lang: 'tr' },
    ukrainian: { ...SOURCES.ukrainian, languages: ['Q8798'] },
    chinese: { people: people('Q148', 'Q865', 'Q8646'), languages: ['Q7850', 'Q9192'], lang: 'en', forms: 'zh' },
    german: { people: people('Q183', 'Q40'), languages: ['Q188'], lang: 'de' },
    ghanaian: { people: people('Q117'), languages: ['Q28026', 'Q36850', 'Q30005', 'Q33287'], lang: 'en' },
    icelandic: { people: people('Q189'), languages: ['Q294'], lang: 'is' },
    japanese: { people: people('Q17'), languages: ['Q5287'], lang: 'en', forms: 'ja' },
    nigerian: { people: people('Q1033'), languages: ['Q56475', 'Q33578'], lang: 'en' },
    portuguese: { people: people('Q45', 'Q155'), languages: ['Q5146'], lang: 'pt' },
    spanish: { people: people('Q29', 'Q96', 'Q414', 'Q739'), languages: ['Q1321'], lang: 'es' },
};
