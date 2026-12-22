// Sentences and sources added to entries of the generated region files, approved by the owner on 22 December 2026
// (archive/review/approved-1969-2010.json, "additions"). Loaded after those files.
(function () {
  var A = [
    {
      "id": "c-741fd0b6b429",
      "text": "Major Jallud denied on 21 August 1980 that there had been a mutiny in the Tobruk garrison. He spoke of a spying case and four arrests: an Italian, a non-commissioned officer and two civilians. Oil company sources told a journalist that the disturbances had been contained and that the road had stayed open; he concluded that they had been exaggerated. A Cairo weekly of 27 August said a state of emergency had been declared in Tobruk and Benghazi and gave 400 victims.",
      "sources": [
        {
          "t": "CIA reading room: New York Times journalist Youssef Ibrahim interviews Qadhafi (1980)",
          "u": "https://www.cia.gov/readingroom/document/cia-rdp05-01559r000400390005-8"
        },
        {
          "t": "FBIS Daily Report, 25 August 1980",
          "u": "https://archive.org/details/micro_IA1176908_0724"
        },
        {
          "t": "JPRS Near East/North Africa Report No. 2185 (22 Sep 1980): funeral procession for a man who died under torture",
          "u": "https://archive.org/details/jprs-report_jprs-76460"
        }
      ]
    },
    {
      "id": "c-741fd0b6b429",
      "text": "A Washington Times article of 8 July 1985, kept in the CIA reading room, says East German advisers reportedly led the loyal troops that put the revolt down, that Western press accounts gave some 400 dead, and that a special Military Security Bureau was set up afterwards with East German help. None of this is confirmed by an official record held here.",
      "sources": [
        {
          "t": "CIA reading room: Washington Times, 8 July 1985: How East German proxy does KGB’s ‘dirty work’",
          "u": "https://www.cia.gov/readingroom/document/cia-rdp90-00965r000302330068-0"
        }
      ]
    },
    {
      "id": "c-093bc12f7ee3",
      "text": "The Saudi news agency, quoting reports from Libya, said students and professors were arrested in Benghazi and accused of planning to kill Gaddafi, and that 117 officers were arrested after a third plot was found out.",
      "sources": [
        {
          "t": "JPRS Near East/North Africa Report No. 2568 (1982)",
          "u": "https://archive.org/details/jprs-report_jprs-81111"
        }
      ]
    },
    {
      "id": "c-f9cd4c3d8fd1",
      "text": "Amnesty International says police opened fire on the demonstration of 17 February 2006, that at least 12 people were shot dead (the article above says 11) and scores were injured, and that the authorities said they had charged ten senior officials; it knew of no trial.",
      "sources": [
        {
          "t": "Amnesty International, UA 41/07: fear of torture (16 February 2007)",
          "u": "https://www.amnesty.org/en/wp-content/uploads/2021/06/mde190052007en.pdf"
        }
      ]
    }
  ];
  A.forEach(function (a) {
    (window.ATLAS_SITES || []).forEach(function (s) {
      if (s.id !== a.id) return;
      // the generated sentence ‘No second source is held for it’ is no longer true for these entries
      s.text = s.text.replace(/This rests on one document: (.+?)\. No second source is held for it\./, 'The entry was first made from one document: $1.') + ' ' + a.text; s.sources = (s.sources || []).concat(a.sources);
    });
  });
})();
// A generated entry that named only the town moves to the place named in a second document, approved by the owner on
// 22 December 2026 (archive/review/approved-benghazi.json, "additions").
(function () {
  var M = [
    {
      "id": "c-0abcd9a926fb",
      "lat": 32.0561,
      "lon": 20.0648,
      "r": 0.5,
      "posSrc": {
        "t": "OpenStreetMap: Qar Yunis camp (معسكر قاريونس)",
        "u": "https://www.openstreetmap.org/way/325753324"
      },
      "text": "The official National Record, volume 10, says that the officers met on a Monday evening in April 1979 at Qar Yunis camp in Benghazi, that it was their first congress since 1969, and that Gaddafi spoke.",
      "where": "Estimated position: the ground that OpenStreetMap calls Qar Yunis camp, 0.5 km margin. It is drawn a few dozen metres from the entry on the camp so that neither covers the other.",
      "sources": [
        {
          "t": "Gaddafi, al-Sijill al-Qawmi (National Record), vol. 10, 1978–1979 (Arabic), Internet Archive",
          "u": "https://archive.org/details/sejel-kome-10"
        }
      ]
    }
  ];
  M.forEach(function (m) {
    (window.ATLAS_SITES || []).forEach(function (s) {
      if (s.id !== m.id) return;
      s.lat = m.lat; s.lon = m.lon; s.r = m.r; s.pos = 'site'; s.posBasis = 'inferred'; s.posSrc = m.posSrc; s.sources = (s.sources || []).concat(m.sources);
      s.text = s.text.replace(/This rests on one document: (.+?)\. No second source is held for it\./, 'The entry was first made from one document: $1.')
        .replace(/Mapped at the centre of [^:]+: the document names the town, not the site\./, m.text + ' ' + m.where);
    });
  });
})();
