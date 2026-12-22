// Entries the owner approved one by one on 22 December 2026 (archive/review/tripoli-approved.json) that belong in a region file.
// 'site' entries carry the published source of their position; 'town' entries name Tripoli only and go to the Intelligence view.
(function () {
  window.ATLAS_SITES = (window.ATLAS_SITES || []).concat([
    {
      id: "tp-lamberz-1978", region: 'tripolitania', pos: 'site', posBasis: 'inferred', posSrc: { t: "OpenStreetMap: farmland in Wadi Suf al-Jin", u: "https://www.openstreetmap.org/way/765484347" }, layer: 'landmark', level: 'documented', y0: 1978, y1: 1978, icon: 'aircraft', kind: 'event',
      name: "Helicopter crash kills East German leader Werner Lamberz, 6 March 1978", lat: 31.42548, lon: 13.99328, r: 25, period: "6 March 1978",
      relevance: "Lamberz, of East Germany’s ruling Politburo, died with everyone else on board after visiting a project in the desert.",
      text: "Libyan radio reported that a helicopter carrying Werner Lamberz, a member of East Germany's ruling Politburo, and his delegation crashed near Tripoli, and that all eleven people on board died. A German journal article of 2008 gives the findings of the Libyan inquiry. The delegation had visited an irrigation project in the Wadi Suf al-Jin, 45 km south of “Beni Wadi”, read here as Bani Walid. Minutes after take-off the pilot told the tower that he had to land seven miles south of the starting point, and the helicopter crashed when it took off again. That is far from Tripoli, and the accounts do not agree. The marker is farmland in that wadi, as an estimate with a wide margin.",
      sources: [{ t: "FBIS Daily Report, 7 March 1978", u: "https://archive.org/details/micro_IA1176908_0045" }, { t: "Jochen Staadt, Bruder Gaddafi, Zeitschrift des Forschungsverbundes SED-Staat 23/2008 (German)", u: "https://zeitschrift-fsed.fu-berlin.de/index.php/zfsed/article/download/274/259" }]
    },
    {
      id: "tr-oxy-arrests-1975", region: 'tripoli', pos: 'town', layer: 'detention', level: 'suspected', y0: 1975, y1: 1975, icon: 'detention', kind: 'event',
      name: "Senior Occidental Petroleum staff arrested, August 1975", lat: 32.8875, lon: 13.1875, r: 12, period: "August 1975",
      relevance: "Several senior Libyan employees of Occidental were arrested without explanation just before the 1 September anniversary.",
      text: "The US Embassy heard reliably that several senior Libyan employees of Occidental Petroleum had been arrested late in the week without explanation, apparently on political charges, shortly before the 1 September anniversary. They are not named, and where they were held is not stated. The embassy's telegram also says two American citizens were arrested without explanation that weekend, and that one was released and told to leave the country. The embassy presumed that the crackdown followed the Muhayshi plot.",
      offWhy: "No source found says where in Tripoli this was.", offDate: '2026-12-22',
      sources: [{ t: "US Embassy Tripoli telegram 1975TRIPOL00988, 31 August 1975", u: "https://wikileaks.org/plusd/cables/1975TRIPOL00988_b.html" }]
    },
    {
      id: "tr-escape-1976", region: 'tripoli', pos: 'town', layer: 'detention', level: 'suspected', y0: 1976, y1: 1976, icon: 'detention', kind: 'event',
      name: "Reported escape attempt by arrested officers, 21 January 1976", lat: 32.8875, lon: 13.1875, r: 12, period: "21 January 1976",
      relevance: "Checkpoints went up on the roads out of Tripoli. The story going round was that officers held over the Muhayshi plot had tried to escape.",
      text: "The US Embassy reported that checkpoints were set up on the roads out of Tripoli and that cars leaving the city were searched. The explanation going round was that officers arrested the previous August over the Muhayshi affair had tried to escape, and are said to have tried to shoot their way out at a checkpoint, killing several security men before being recaptured. It was a rumour, accounts of it varied, and it is not confirmed here.",
      offWhy: "The US Embassy says accounts differed on where it happened, and no source found settles it.", offDate: '2026-12-22',
      sources: [{ t: "US Embassy Tripoli telegram 1976TRIPOL00104, 25 January 1976", u: "https://wikileaks.org/plusd/cables/1976TRIPOL00104_b.html" }]
    },
    {
      id: "tr-bhutto-rally-1979", region: 'tripoli', pos: 'town', layer: 'landmark', level: 'documented', y0: 1979, y1: 1979, icon: 'protest', kind: 'event',
      name: "Pakistanis rally for Bhutto, 12 February 1979", lat: 32.8875, lon: 13.1875, r: 12, period: "12 February 1979",
      relevance: "A demonstration asking for Bhutto's life to be spared. A Pakistani diplomat said the authorities had staged it.",
      text: "Libyan media reported a large demonstration of Pakistanis in Tripoli asking for Bhutto's life to be spared. A Pakistani diplomat told the US Embassy that local authorities had staged it. The place is not given.",
      offWhy: "No source found says where in Tripoli this was.", offDate: '2026-12-22',
      sources: [{ t: "US Embassy Tripoli telegram 1979TRIPOL00254, 14 February 1979", u: "https://wikileaks.org/plusd/cables/1979TRIPOL00254_e.html" }]
    },
    {
      id: "tr-passports-department", region: 'tripoli', pos: 'town', layer: 'landmark', level: 'documented', y0: 1979, y1: 1988, icon: 'protest',
      name: "Rallies at the Passports Department, 1979 and 1988", lat: 32.8875, lon: 13.1875, r: 12, period: "7 November 1979, 12 March 1988",
      relevance: "Passport staff demonstrated for revolutionary committees in the police in 1979. In 1988 Gaddafi spoke outside the building about Libyans who had been banned from travelling.",
      text: "On 7 November 1979 officers and staff of the Passport Department demonstrated in support of revolutionary committees in the police force, and Gaddafi praised them. On 12 March 1988 he spoke to a rally outside the department and said he was sorry that a large number of Libyans had been forbidden from travelling freely. The address is not given.",
      offWhy: "No source found gives the department’s address in those years; where it stands today does not show where it was then.", offDate: '2026-12-22',
      sources: [{ t: "FBIS Daily Report, 9 November 1979", u: "https://archive.org/details/micro_IA1176908_0482" }, { t: "CIA reading room: AL-QADHDHAFI ADDRESSES 12 MARCH RALLY (12 March 1988)", u: "https://www.cia.gov/readingroom/document/cia-rdp05-01559r000400430024-2" }]
    },
    {
      id: "tr-plo-office-1979", region: 'tripoli', pos: 'town', layer: 'security', level: 'suspected', y0: 1979, y1: 1979, icon: 'decree', kind: 'event',
      name: "Armed men surround a PLO office, 16 December 1979", lat: 32.8875, lon: 13.1875, r: 12, period: "December 1979",
      relevance: "The day Libya closed the PLO's Benghazi office, armed men were sent into its Tripoli office, the Palestinian news agency said.",
      text: "The Palestinian news agency WAFA, quoted by AFP, said Libyan authorities had surrounded a PLO office in Tripoli and sent armed men into the building, on the day Libya closed the PLO office in Benghazi. The address is not given.",
      offWhy: "No source found says where in Tripoli this was.", offDate: '2026-12-22',
      sources: [{ t: "FBIS Daily Report, 17 December 1979", u: "https://archive.org/details/micro_IA1176908_0504" }]
    },
    {
      id: "tr-green-hope-hall", region: 'tripoli', pos: 'town', layer: 'landmark', level: 'documented', y0: 1982, y1: 1982, icon: 'assembly',
      name: "Green Hope Hall (Al-Amal al-Akhdar)", lat: 32.8875, lon: 13.1875, r: 12, period: "1982",
      relevance: "The hall where the General People's Congress met in January 1982. The map already has a security building called Al-Amal al-Akhdar at Gharghour; no source we hold says they are the same place.",
      text: "The General People's Congress met here on 3 January 1982, when the oil secretary addressed it, and Gaddafi spoke at the opening of an international conference here on 15 June 1982. A security building at Gharghour has the same name; no source held says they are the same place.",
      offWhy: "No source found says where in Tripoli this was.", offDate: '2026-12-22',
      sources: [{ t: "FBIS Daily Report, 4 January 1982", u: "https://archive.org/details/micro_IA1176908_1079" }, { t: "FBIS Daily Report, 16 June 1982", u: "https://archive.org/details/micro_IA1176908_1198" }]
    },
    {
      id: "tr-parade-1982", region: 'tripoli', pos: 'town', layer: 'landmark', level: 'documented', y0: 1982, y1: 1982, icon: 'protest', kind: 'event',
      name: "March of more than 50,000 and military parade, June 1982", lat: 32.8875, lon: 13.1875, r: 12, period: "June 1982",
      relevance: "A Nigerian news agency reporter described the march to the city square. The report is dated 18 June and says only that it happened “recently”.",
      text: "A Nigerian news agency reporter described more than 50,000 people marching to the city square, at a ceremony that included a military parade. The figure is the agency's own. The report is dated 18 June and says only that it happened “recently”.",
      offWhy: "The report says only “the city square”, and no source found names it.", offDate: '2026-12-22',
      sources: [{ t: "FBIS Daily Report, 21 June 1982", u: "https://archive.org/details/micro_IA1176908_1201" }]
    },
    {
      id: "tr-peoples-court-1982", region: 'tripoli', pos: 'town', layer: 'security', level: 'documented', y0: 1982, y1: 1982, icon: 'decree', kind: 'event',
      name: "People’s Court verdicts in corruption cases, October 1982", lat: 32.8875, lon: 13.1875, r: 12, period: "3 October 1982",
      relevance: "The People's Court ruled on people sent to it by the revolutionary court for political and administrative corruption.",
      text: "The court ruled in open session on people sent to it by the revolutionary court for political and administrative corruption, a Libyan newspaper reported. The defendants are not named here. Where the court sat is not given.",
      offWhy: "No source found says where in Tripoli this was.", offDate: '2026-12-22',
      sources: [{ t: "Near East/North Africa Report No. 2677 (14 December 1982), Internet Archive", u: "https://archive.org/details/ufiche-test-document_jprs-82462" }]
    },
    {
      id: "tr-congress-plot-1985", region: 'tripoli', pos: 'town', layer: 'battle', level: 'suspected', y0: 1985, y1: 1985, icon: 'battle', kind: 'event',
      name: "Soldiers’ reported plan to bomb the Palace of Congress, March 1985", lat: 32.8875, lon: 13.1875, r: 12, period: "March 1985",
      relevance: "Thirty soldiers in Benghazi were reported to have planned to fly an armed plane to Tripoli and bomb the hall while Gaddafi was inside.",
      text: "A CIA review said a group of 30 soldiers in Benghazi planned in early March to fly an armed plane to Tripoli and bomb the Palace of Congress when Gaddafi was present, and that the plot reportedly failed because one of them talked. It is one report. The position of the hall is not given.",
      offWhy: "No source found shows which hall in Tripoli was meant by the “Palace of Congress”.", offDate: '2026-12-22',
      sources: [{ t: "CIA reading room: TERRORISM REVIEW (8 April 1985)", u: "https://www.cia.gov/readingroom/document/15455977" }]
    },
    {
      id: "tr-stoni-dump-1954", region: 'tripoli', pos: 'town', layer: 'military', level: 'documented', y0: 1954, y1: 1954, icon: 'military',
      name: "Bir el-Osta Saleh ammunition dump (“Stoni”)", lat: 32.8875, lon: 13.1875, r: 12, period: "1954",
      relevance: "The ammunition dump of the U.S. Wheelus air base, east of Tripoli. A CIA report says a communist cell in Tripoli discussed setting it on fire in April 1954.",
      text: "A CIA report of May 1954 describes Bir el-Osta Saleh, east of Tripoli and known as “Stoni”, as the ammunition dump of the US Wheelus air base. It says a communist cell in Tripoli discussed setting it on fire in April 1954. No position is given.",
      offWhy: "The report says only that it was east of Tripoli, and no map or place list read shows the name.", offDate: '2026-12-22',
      sources: [{ t: "CIA reading room: COMMUNIST ACTIVITIES IN TRIPOLI AREA (14 May 1954)", u: "https://www.cia.gov/readingroom/document/cia-rdp80-00810a004100790006-4" }]
    }
  ]);
})();
