/* Benghazi: entries written from the review candidates that two or more stored documents support.
   Positions are the centre of Benghazi (Wikipedia's coordinates); no document gives a coordinate for the specific place.
   Owner's instruction in chat, 16 Nov 2026: finish the remaining regions from the sources already held. Victims are not named here
   even where a published source names them (the corrections page offers families removal, and a name adds nothing to the record
   of the event); anything resting on a hostile source alone, or dated after 2011, was left out. */
(function () {
  window.ATLAS_SITES = (window.ATLAS_SITES || []).concat([
    {
      id: 'bn-1969-coup', region: 'benghazi', pos: 'town', layer: 'landmark', level: 'documented', y0: 1969, y1: 1969,
      name: 'The coup of 1 September 1969 is launched from Benghazi', lat: 32.1167, lon: 20.0667, r: 8, period: '1 September 1969',
      relevance: 'The Free Officers seized power in Benghazi and abolished the monarchy; Muammar Gaddafi\'s rule begins here.',
      text: 'The Library of Congress country study says that on 1 September 1969 about seventy young army officers and enlisted men, mostly of the Signal Corps, seized control of the government and abolished the Libyan monarchy; the coup was launched at Benghazi. Wikipedia\'s articles on the Free Officers movement and on the history of Libya under Gaddafi give the same account, and say Gaddafi had founded the Free Officers movement at the Royal Military Academy in Benghazi. The country study reports no deaths or violent incidents in the seizure. Wikipedia adds that the coup was completed within hours. The entry marks the start of the period of the map; it is mapped at the centre of Benghazi, not at a specific building.',
      sources: [
        { t: 'Library of Congress country study, Libya: The September 1969 Coup', u: 'http://countrystudies.us/libya/28.htm' },
        { t: 'Wikipedia, Free Officers movement (Libya)', u: 'https://en.wikipedia.org/wiki/Free_Officers_movement_(Libya)' },
        { t: 'Wikipedia, History of Libya under Muammar Gaddafi', u: 'https://en.wikipedia.org/wiki/History_of_Libya_under_Muammar_Gaddafi' }
      ]
    },
    {
      id: 'bn-1977-hangings', region: 'benghazi', pos: 'town', layer: 'massacre', level: 'testimony', y0: 1977, y1: 1977,
      name: 'Public hanging of students, Benghazi, April 1977 (reported)', lat: 32.1167, lon: 20.0667, r: 5, period: 'April 1977',
      relevance: 'Students arrested after the 1976 protests were reported to have been hanged in public in Benghazi.',
      text: "A statement of the Libyan opposition, published in London in 1979 and translated by the US Joint Publications Research Service, says three students were hanged on the gallows in the main square of Benghazi; a second JPRS item (1980) adds that they were brought from Tripoli Central Prison, were hanged in the main square in front of the Socialist Union, and that an Egyptian man and a Libyan businessman were executed at the port of Benghazi. Wikipedia's article on the 1976 protests says students were publicly executed in Benghazi on the anniversary of the protests, with anti-Gaddafi military officers executed later that week, and an Arabic Wikipedia article on human-rights violations under Gaddafi says students were hanged in public before thousands of spectators. The opposition statements are partisan accounts and the two Wikipedia articles are secondary; no first-hand or official record is held here, which is why the entry is graded as testimony and not as documented. The date is taken as April 1977 from the Wikipedia article; the JPRS items do not give a day. The students are not named here. Sources added later give more. Libyan media, reported by the US Embassy, and Amnesty International both say five people were hanged in public on 7 April 1977, one of them an Egyptian, after a People's Court convicted them of sabotage; the media also spoke of a church burning, and Amnesty says there was no right of appeal. One Egyptian got 15 years and eight people were acquitted. A former student tried with two of them says a military tribunal in Tripoli recommended death for nine students and that those two were hanged. Omar Dabboub's daughter told the Tarikhi project that he and Mohamed Bin Saud were hanged at Socialist Union Square, near the sea, that her father's body was left for eight hours and that traffic was sent past it.",
      sources: [
        { t: 'JPRS Near East/North Africa Report No. 2038 (Libyan opposition statement, AL-JIHAD, London, September 1979), Internet Archive', u: 'https://archive.org/details/jprs-report_jprs-74485' },
        { t: 'JPRS Near East/North Africa Report No. 2148, Internet Archive', u: 'https://archive.org/details/jprs-report_jprs-76051' },
        { t: 'Wikipedia, 1976 Libyan protests', u: 'https://en.wikipedia.org/wiki/1976_Libyan_protests' },
        { t: 'Arabic Wikipedia, human-rights violations under Gaddafi', u: 'https://ar.wikipedia.org/wiki/%D8%A7%D9%86%D8%AA%D9%87%D8%A7%D9%83%D8%A7%D8%AA_%D8%AD%D9%82%D9%88%D9%82_%D8%A7%D9%84%D8%A5%D9%86%D8%B3%D8%A7%D9%86_%D9%81%D9%8A_%D8%B9%D9%87%D8%AF_%D8%A7%D9%84%D9%82%D8%B0%D8%A7%D9%81%D9%8A' }, { t: "US Embassy Tripoli telegram 1977TRIPOL00453, 11 April 1977", u: "https://wikileaks.org/plusd/cables/1977TRIPOL00453_c.html" }, { t: "Bashir Jarbou interview, Tarikhi", u: "https://tarikhi.org/interview/bashir-jarbou/" }, { t: "Ilham Dabboub interview, Tarikhi", u: "https://tarikhi.org/interview/ilham-dabboub/" }, { t: "Amnesty International Newsletter, May 1977", u: "https://www.amnesty.org/en/wp-content/uploads/2021/06/nws210051977en.pdf" }]
    },
    {
      id: "bn-us-facility-2012", region: 'benghazi', pos: 'site', posBasis: 'inferred', posSrc: { t: "OpenStreetMap: gate of a walled compound, Benghazi", u: "https://www.openstreetmap.org/node/1166063441" }, layer: 'battle', level: 'documented', y0: 2012, y1: 2012, icon: 'battle', kind: 'event',
      name: "U.S. facility under fire, Benghazi, 12 September 2012", lat: 32.05736, lon: 20.08842, r: 0.5, period: "12 September 2012",
      relevance: "A CIA report written during the night of the attacks on U.S. buildings in Benghazi, about the second compound, called the annex.",
      text: "A CIA report written on the morning of 12 September 2012 says a US facility in Benghazi had been under heavy fire since about 4:30 in the morning, including mortars and rocket-propelled grenades. A later CIA report calls it “a separate U.S. facility”, not the consulate, and a House of Representatives report puts the mortar attack at the annex, at a quarter past five. No official document read prints its position. The marker is the gate of a walled compound on OpenStreetMap that fits a published map of the attacks, so it is an estimate.",
      sources: [{ t: "CIA reading room: SUBSTANTIVE REVISION: SITUATION REPORT AS OF 0630 12 SEPTEMBER 2012 (LOCAL TIME) IN BENGHAZI, LIBYA: UPDATE ON ATTACK TO U.S. FACILITY IN BENGHAZI, LIBYA (12 September 2012)", u: "https://www.cia.gov/readingroom/document/06398501" }, { t: "CIA reading room: report on the attacks in Benghazi (14 September 2012)", u: "https://www.cia.gov/readingroom/document/06398504" }, { t: "US House Intelligence Committee, report on the Benghazi attacks (2014)", u: "https://icct.nl/sites/default/files/import/publication/benghazi-hpsci.pdf" }]
    },
    {
      id: "bn-racetrack-2012", region: 'benghazi', pos: 'site', posBasis: 'inferred', posSrc: { t: "OpenStreetMap: road junction beside an oval track, Benghazi", u: "https://www.openstreetmap.org/node/6167854570" }, layer: 'battle', level: 'suspected', y0: 2012, y1: 2012, icon: 'battle', kind: 'event',
      name: "Racetrack used to fire mortars, Benghazi, 12 September 2012", lat: 32.05102, lon: 20.0879, r: 0.5, period: "12 September 2012",
      relevance: "The CIA report says the mortars were fired from a racetrack close to the U.S. facility.",
      text: "The same CIA report on the attacks of 12 September 2012 says the mortar fire had been launched from a racetrack close to the US facility. A CIA report of 14 September gives this as an assessment and puts the racetrack about 800 metres south of the facility. In 2014 Fox News quoted a US official, not named, who said that an early lead on a field half a mile southeast of the annex had not held up, partly because the mortars were fired from farther away. No map read names the track. The marker is at the edge of an oval track seen on satellite pictures south of the annex, as an estimate.",
      sources: [{ t: "CIA reading room: SUBSTANTIVE REVISION: SITUATION REPORT AS OF 0630 12 SEPTEMBER 2012 (LOCAL TIME) IN BENGHAZI, LIBYA: UPDATE ON ATTACK TO U.S. FACILITY IN BENGHAZI, LIBYA (12 September 2012)", u: "https://www.cia.gov/readingroom/document/06398501" }, { t: "CIA reading room: report on the attacks in Benghazi (14 September 2012)", u: "https://www.cia.gov/readingroom/document/06398504" }, { t: "Fox News, March 2014, on the mortar attack in Benghazi", u: "https://www.foxnews.com/politics/evidence-casts-doubt-on-ex-cia-leaders-claims-on-benghazi-mortar-attack" }]
    },
    {
      id: "bn-stadium-2021", region: 'benghazi', pos: 'site', posSrc: { t: "OpenStreetMap: Benina Martyrs Stadium", u: "https://www.openstreetmap.org/way/616855608" }, layer: 'landmark', level: 'documented', y0: 2021, y1: 2021, icon: 'landmark',
      name: "Martyrs of February Stadium, Benina", lat: 32.08011, lon: 20.26153, r: 0.5, period: "2021",
      relevance: "Libya's national team played its first home game since 2013 here.",
      text: "Libya's national football team played its first home game since 2013 here on 25 March 2021 and lost 2–5 to Tunisia, Wikipedia says. The stadium stands at Benina, east of the city. Until the uprising of 2011 it was called the Hugo Chávez Stadium.",
      sources: [{ t: "Wikipedia: Libya national football team", u: "https://en.wikipedia.org/wiki/Libya_national_football_team" }, { t: "Al Jazeera, 26 March 2021", u: "https://www.aljazeera.com/news/2021/3/26/international-football-returns-to-libya-after-seven-year-hiatus" }, { t: "BBC News, 8 March 2011", u: "https://www.bbc.co.uk/news/world-latin-america-12682846" }]
    }
  ]);
})();
