# Audit of the historical imagery work

Six reviewers read the code, a seventh tried to disprove every point. 40 points came in, 38 of them different: 24 hold as stated, 13 partly, 1 was wrong. The checker added 11 of its own.

"Done" is in this branch. "Solved by the new way" means the new pipeline does not have the fault; the older script is unchanged. "Next" waits for a decision. "Left" means not worth changing, with the reason.

| No. | What was found | Where | Holds? | What was done | State |
|---|---|---|---|---|---|
| 1 | The automatic map build writes straight to the live branch, with no test first. | `maps.yml` 28 | yes | A failed step now stops the run, and the tile test must pass before anything is saved. | done |
| 2 | A failed tile step was ignored and the half-finished result saved with a success message. | `usgs-download.yml` 43 | yes | The step now stops the run; tiles are saved only when every step worked. | done |
| 3 | Two automatic jobs write the same file and could run at the same time. | `usgs-download.yml` 9 | partly | Both now wait for each other on the same branch. | done |
| 4 | The status file of the frame fitting is overwritten by every run (found twice, also as no. 9). | `usgs-register.py` 27 | yes | New work keeps a full record per step (the manifest). The old script is unchanged. | solved by the new way |
| 5 | A layer's record does not say exactly which scan it came from. | `usgs-download.py` 169 | partly | New layers carry scan names, checksums, dates and licence, all searchable in the registry. | done |
| 6 | No test looked at the imagery at all. | `preflight.mjs` 97 | yes | Added: tests of the picture-making on made-up film with a known answer, and a test of files and browser behaviour that also runs before every automatic save. | done |
| 7 | The stated error was measured on the same points the fit used. | `usgs-register.py` 342 | yes | One 640 m window in five is set aside before anything is fitted, the others take turns at being left out, and the worse of the two figures is reported. | done |
| 8 | The error was worked out for a different kind of map than the one shipped. | `usgs-register.py` 396 | yes | The error is measured on the very map that makes the picture, and again on the finished picture. | done |
| 10 | Records say "hand-marked landmarks" where a matching program found them. | `usgs-register.py` 346 | yes | New records name the method. The six older records still have the old wording. | next |
| 11 | One setting in the old matching script has no effect. | `usgs-match.py` 133 | partly | The new code averages properly. The checker expects no gain from changing the old script. | left |
| 12 | Joins between scan pieces were sometimes a guess, off by up to about 17 m (1976 south). | `usgs-download.py` 118 | partly | Where a new layer needs two pieces, the strip of film both show is compared in 48 places (1984: they fit within 0.16 film pixels); no measurement, no join. The older layers keep theirs until they are redone. | solved by the new way |
| 13 | The old point filter works round by round. | `usgs-match.py` 242 | partly | Not changed: the checker showed the proposed change would stop the search. | left |
| 14 | A cut-off download could be accepted. | `usgs-download.py` 58 | partly | Size and checksum are checked for every file; a wrong one is refused. | done |
| 15 | The old download step does not try again when the archive is busy. | `usgs-download.py` 49 | yes | The new step waits and tries again, and never exceeds the archive's pace. | done |
| 16 | A failed 2 to 5 GB download started again from zero. | `usgs-download.py` 188 | yes | It now carries on where it stopped. | done |
| 17 | The daily check for new Tripoli film says OK even when it failed. | `usgs-declass.py` 65 | yes | Not changed: it would start sending failure mails. Your choice. | next |
| 18 | The Tripoli search stops at 500 results. | `usgs-declass.py` 26 | partly | No effect: Tripoli has 140. The new search reads every page. | left |
| 19 | Error text from the archive was saved to a public file as it came. | `usgs-declass.py` 28 | yes | The account name and token are now removed from it first. | done |
| 20 | A text box in an automatic job went straight into a command. | `usgs-download.yml` 41 | yes | It is now passed on safely. | done |
| 21 | The clean-up script would delete every sharp tile of a city other than Tripoli (found twice, also as no. 28). | `prune-hi-tiles.py` 40 | yes | It now stops and deletes nothing if published tiles would go. Tried on a copy: it would have removed 3,179. | done |
| 22 | The old frame fitting only works around Tripoli. | `usgs-register.py` 23 | yes | The new way takes any place in Libya; nothing in it names a city. | solved by the new way |
| 23 | The old archive search covers only Tripoli. | `usgs-declass.py` 18 | no | Wrong as stated: the new search already took any region. | left |
| 24 | Distances were worked out with Tripoli's latitude: 0.8% off in Benghazi, about 12% in the far south. | `usgs-register.py` 30 | yes | The new way uses each place's own latitude. | solved by the new way |
| 25 | Some map controls assume Tripoli. | `app.js` 9 | partly | Partly right, and not about imagery. Left alone. | left |
| 26 | One limit on the number of files is shared by all of Libya. | `prune-hi-tiles.py` 9 | yes | Explained in the report; the test now counts the files. | done |
| 27 | Tripoli in some labels of the old download step. | `usgs-download.py` 43 | yes | Cosmetic. Left alone. | left |
| 29 | If a helper program is missing, a layer's outline is drawn too wide without a word. | `coverage-cutline.py` 33 | yes | The fallback is gone and the helper is always installed. The outline of the 1983 layer is identical. | done |
| 30 | A changed setting did not rebuild a layer. | `build-overlays.sh` 13 | yes | New work notices any change in what went in and redoes only that step. | solved by the new way |
| 31 | Zoomed-out tiles are compressed several times. | `build-overlays.sh` 76 | partly | New tiles are compressed once. Not worth redoing the old ones (about 1 dB). | solved by the new way |
| 32 | Moving one landmark meant downloading the whole frame again. | `usgs-download.py` 186 | yes | Every scan is downloaded once into a shared store. | solved by the new way |
| 33 | Large temporary copies. | `build-overlays.sh` 34 | partly | Partly right; the new way writes one compressed picture. | solved by the new way |
| 34 | The "finished" marker counted the wrong kind of file and always said 0. | `build-overlays.sh` 78 | yes | It counts the right files, and an empty layer now stops the run. | done |
| 35 | Browsers asked again for every map tile on each visit. | `_headers` 10 | partly | Tiles may now be kept for 7 days; every layer has a version in its address, so a changed one is fetched anew. | done |
| 36 | Tiles that do not exist were asked for anyway, and each miss was counted as a visit. | `worker.js` 895 | yes | The map now knows which tiles exist and never asks for others. | done |
| 37 | 4,547 of 13,148 tiles (35%) are completely empty. | `overlays.js` 187 | yes | New layers write none, and the map no longer counts the old ones as pictures. Deleting them would free 4,547 files of the 20,000 allowed; that changes published files, so it waits for you. | next |
| 38 | A place with no picture looked the same as one still loading. | `app.js` 477 | yes | The label now says "loading" or "no picture here". | done |
| 39 | The day the picture was taken was not in the credit line. | `build-overlays-index.mjs` 19 | partly | New layers show it there. The older ones have it in their description. | done |
| 40 | The project notes were out of date about tile counts. | `CLAUDE.md` 74 | partly | Updated. | done |

## Added by the checker

| No. | What was found | What was done | State |
|---|---|---|---|
| C1 | The account behind the public address takes at most 20,000 files. | Counted in the test. See "All of Libya" in the report. | done |
| C2 | Nothing rejected bad points: 25 of them lie more than 100 m from where their neighbours put them, the worst about 380 m. | New points must agree with their neighbours. The six Tripoli layers still have the bad ones. | next |
| C3 | There was no way to start in a city without older film. | Solved: the place is found on the film by comparing it with a 2014 picture or with film already lined up. | done |
| C4 | Comparing film with film was broken in the old script. | The new way does it; the 1966 and 1984 dates depend on it. | done |
| C5 | A layer without the sharpest level broke the site. | Each layer now states its own levels. | done |
| C6 | Older layers were blank at the zoom a phone opens with. | They now show from further out. | done |
| C7 | The picture people checked was not the picture that was published. | Checks now use the finished picture and tiles. | done |
| C8 | A half-finished layer could go live by merging it. | A layer is listed on the site only after its checks passed. | done |
| C9 | The old way matched on a shrunken copy of the film. | The new way works at full sharpness. | done |
| C10 | The list of historical maps did not name the city. | It is grouped by city. | done |
| C11 | The backup copy on GitHub may hold at most 1 GB; it is at about 760 MB. | Stated in the report as a limit for all of Libya. | next |

## Review of the new pipeline

One reviewer who had not built it, reading and running only. Ten findings, all acted on.

| No. | What was found | Where | What was done | State |
|---|---|---|---|---|
| P1 | Every place but Benghazi started with a shift nobody had measured (Tripoli 4.7 to 6.1 m, Tobruk 4.9 m). | `plan.py`, `pipeline.py` | How far the two editions of the reference picture lie apart is now measured per place before the first picture is made. No place starts without it. | done |
| P2 | 1966: the stated 1.2 m was mostly agreement with the 1976 and 1979 film, not with today's picture; thin windows could flatter the figure. | `pipeline.py`, `accuracy.py` | New rule: a window counts only with 30 agreeing matches, every window weighs the same, whole windows are held back, nothing is screened out for looking wrong, and the error of a borrowed film picture is added. | done |
| P3 | The check of the finished picture passed 1966 on 21 points. | `validate.py` | Less than 8 windows and 50 points now gives "not judged", and the map does not offer the layer. Then a date that passed, or a reader's eye, has to settle it. | done |
| P4 | Saved work was taken up again without checking what it was made from. | `align.py`, `pipeline.py`, `region.py` | The work folder, the reference pictures and every saved match now carry the version of what they were made from; a line cut short is skipped; `--force` starts clean. | done |
| P5 | New places were aligned oldest first, on references nobody had checked. | `plan.py`, `pipeline.py` | Newest first. Only a layer within the limits and with no failed check may serve as a reference. | done |
| P6 | A GitHub run that had to wait in line lost its results. | `imagery-process.yml` | It works on the newest state of the branch and collects again before each try. | done |
| P7 | The imagery jobs could write to the live branch when started by hand. | `imagery-*.yml` | They refuse to run on `main`. | done |
| P8 | The archive's key could have been readable in public logs, had it been stored as a plain variable. | `imagery-acquire.yml` and three others | Checked in the logs of all four jobs: it is stored as a secret and hidden. The fallback to a plain variable is gone. | done |
| P9 | Setting up a place could choose the poorer frame (Sirte 1979: 60% instead of 100% covered) or take a failed coastline answer for "no coast". | `plan.py`, `region.py` | Frames are chosen by how much they cover; such an answer is now an error. Sirte is corrected. | done |
| P10 | `acquire` handled one of five scenes and reported success; a failed layer reported success the second time. | `__main__.py` | Every scene is handled; the exit code comes from the record. | done |

## Review of the map

One reviewer who had not built it, reading and running only. Ten findings, all acted on.

| No. | What was found | Where | What was done | State |
|---|---|---|---|---|
| W1 | The list of old maps opened with its title and "Done" button out of sight. | `index.html` | The header stays in view. | done |
| W2 | The label could stay on "loading" on a fully drawn map. | `app.js` | It asks the map whether anything is still on its way. | done |
| W3 | Empty tiles counted as pictures: 25 places opened an old map with nothing at the pin. | `build-overlays-index.mjs` | Empty tiles are left out of the list. Some of the 25 lie in partly filled tiles and still open an empty corner. | done |
| W4 | Asked for a year only, the map could fly to the wrong city or pick the frame that does not cover the place. | `app.js` | It takes a layer with a picture in view first, then the nearest. | done |
| W5 | Ticking a layer in the country view did nothing. | `app.js` | The map goes to the pictures, and the label says "zoom in to see it". | done |
| W6 | A rebuilt older layer could show old and new pictures side by side for a week. | `_headers`, `build-overlays-index.mjs` | The older layers have a version in their address too. | done |
| W7 | With several layers on, the label covered the + button on phones. | `workstation.css` | It wraps and keeps clear of the buttons. | done |
| W8 | New English words in the Arabic interface. | `i18n.js` | Translated: the city names, "loading", "no picture here", "zoom in to see it", "1983 map". | done |
| W9 | Screen readers could not tell the cities apart. | `app.js`, `index.html` | Sliders carry the layer's full title; changes of the label are announced. | done |
| W10 | A CORONA frame would have been described as the wrong satellite. | `build-overlays-index.mjs` | The text follows the camera; an unknown camera stops the build. | done |

## Found by trying the map by hand

Two testers used the map with the new pictures beside the site as it is live, one on a computer, one on phones.

| No. | What was found | Where | What was done | State |
|---|---|---|---|---|
| H1 | With several old pictures on, their credits filled a third of a phone's map and lay over the "Exit comparison" button; on a computer they ran behind the AI guide. The live site has this too. | `workstation.css` | On phones three lines, the rest by scrolling; on a computer they stop before the guide's box. The button lies above them. | done |
| H2 | With pictures of both cities on, the label ran to five lines and named only Benghazi. | `app.js` | One entry for each city and state, and both cities are named. With Tripoli's maps alone it reads as before. | done |
| H3 | Pictures that failed without a connection stayed blank after it came back, and the label named the year as if it were shown. The live site has this too. | `app.js`, `i18n.js` | The label says "could not load", in Arabic too. They are asked for again when the connection is back or the map is moved. | done |
| H4 | The Layers button did nothing when pressed with Enter or Space, and Escape in the list of old pictures closed the panel behind it as well. The live site has this too. | `workstation.js`, `app.js` | The list opens with the keyboard alone; Escape closes only the list and goes back to its button. | done |
| H5 | In the Arabic list the full stops of the English titles and notes stood on the wrong side. The live site has this too. | `workstation.css` | They stand at the end. The titles themselves are still English. | done |
| H6 | "Then and now" on 9 records in Tripoli offers an older map that is blank at that very spot, and near the edges of the older layers the label names a year although nothing is drawn. The live site has this too. In Benghazi all 81 buttons cover their pin, and the label was right at all 1,260 places tried. | `app.js` | Left: the older layers have no outline of what they show. It goes away when they are made the new way, which writes one. | next |
| H7 | "Copy link" does not carry the old picture that is on. The live site has this too. | `app.js` | Left as it is: it would be a new feature of the links. | next |

## Found by the checks on the finished pictures

| No. | What was found | Where | What was done | State |
|---|---|---|---|---|
| R1 | Through calm water the old film shows the sea floor. In 1966 about 30 of 451 measured squares lay on it, all off by the same 7 m east and 7 m north, and pulled the harbour by 1 to 2 m. | `accuracy.py`, `validate.py` | Points on water no longer count, for fitting or for checking. The film's own darkness decides what is water: quays were built there since. | done |
| R2 | The first full check failed 1966 by a 95% figure of 18.6 m that rested on 29 points in 4 windows. One quay corner had been matched with another corner, built after 1984. | `validate.py` | From so few points a 95% figure is only the worst point, so it can no longer fail a layer by itself; the typical error still can. Every point more than 8 m off is now listed, looked at and explained. **This rule was changed after it had been used once**, so judge the 1966 result with that in mind. | done |
| R3 | 1966 was taken at a slant. Roofs lean to the south-west, the Berka barracks' by about 12 m, while the ground beside them is right. | `regions/benghazi.json` | Not corrected, since only the ground can be lined up. Readers see a remark on the layer. | done |
| R4 | Two runs of the same scan gave different results: 1979 found 21,600 matches once and 15,100 the next time, and 1966 came out within the 8 m limit once and outside it the next time. Whichever helper finished first set the starting point. | `align.py` | The likeliest place now always wins, so the same scan starts alike every time. A new pass at half sharpness gives every window its own start, so the result hardly depends on the first guess, and leaves out windows with nothing alike. In a trial that lost 2 good windows of about 60 (1979) and 2 of about 46 (1966); the full run afterwards still had as many usable windows as the one before, or a few more. Matching 1966 took 498 s instead of 764 s; the other dates took as long as before or up to a sixth longer. | done |
| R5 | The first inspectors of the finished sheets missed 4 of 12 faults planted to test them. | review | The sheets of the final pictures were inspected again by stronger reviewers, who found all 12. Results of the first round are not used. | done |
| R6 | Read by eye beside the 1976 picture, 1966 first came out 4.1 m off, over the limit of 3.2 m. Four of the five readings were ones to which the readers themselves gave about one chance in three, and at those spots they had paired different things. | `blind.py`, `validate.py` | New rule for every date: a reading counts only if its reader gives it at least even odds; the others stay on file. Then a second round: 32 spots picked from the 1966 film alone, four stronger readers, new hidden shifts. With the one sure place of the first round that makes 30 places read, typically 1.8 m off and 4.4 m at worst. **The rule came after the first result**, so the second round, not the first, is the evidence. | done |
| R7 | Somebody new to the pipeline followed the guide and got stuck six times: a crash when no register existed yet, a command that took Benghazi for granted, place names with a capital or a space, and three settings nobody had explained. | `__main__.py`, `region.py`, `export.py`, `README.md` | All six fixed. No command assumes a city any more. | done |
| R8 | Three browser checks failed now and then: the test slowed down the tiles of every page at once to look at the "loading" label, also those of the pages beside it. | `test-imagery.mjs` | Only the page that asks for slow tiles gets them. The map code was right. Three full runs in a row pass. | done |
| R9 | A second reviewer read the newest checking code and found nine weak spots. The gravest: a date that was judged on another date kept its pass when that other one was remade or failed. Others: of two dates that could stand in, the wrong one could be taken; hidden shifts of one round could be scored with answers from another; a missing package made a run wait for ever. | `validate.py`, `blind.py`, `align.py`, `collect.py`, `__main__.py` | All fixed, seven with a test of their own. None of them touched a figure of the four dates. A date that was lined up with the one it is judged on is now marked as less sure, unless at least 8 places were read by eye as well. | done |

For every numbered point the code, the evidence, the proposal, the expected gain and the risk are in [`audit-details.json`](audit-details.json), as the reviewers wrote them, with the checker's verdict. A gain nobody measured says "not measured".
