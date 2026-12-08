# Changelog

## [0.15.0] (2026-12-09)

### Bug Fixes

- **core:** keep front matter values unchanged in fmt ([#1165]) ([#1167])
  ([80c6cd7]), closes [#1165]
- **core:** keep front matter that fmt cannot rewrite safely ([#1164]) ([c7abc57]),
  refs [#1161]. The closing `---` must now be on its own line.
- **cli:** use delivered glossaries for MSL-Q500 ([#1156]) ([149a74c]), closes
  [#1156]
- **core:** give the lockfile diagnostics their own codes ([#1146]) ([f36d788]),
  closes [#1146]
- **cli:** report unreadable project files in create ([#1153]) ([#1158])
  ([543bd6f])
- **cli:** use the file's own project in doc build, insert, create and next-id
  ([#1151]) ([#1157]) ([39f7439])
- **cli:** insert and create follow type inference and report required
  attributes ([#1131]) ([#1147]) ([ad4b327])
- **render:** show effective attributes and every Labels trailer in doc build
  ([#1122]) ([#1142]) ([29aeaba])
- **cli:** read project glossary files in lint and check ([#1137]) ([#1141])
  ([595f718]), closes [#1137]
- **cli:** build the desk document ETag and render from one consistent snapshot
  ([#1124]) ([#1140]) ([094f3bc])
- **core:** generate inverses for trace values written as display IDs ([#1106])
  ([#1136]) ([41e3c47])
- **cli:** doctor reports default attribute issues ([#1103]) ([#1130])
  ([bc72922])
- **mcp:** reload the profile chain when it changes and on a forced refresh
  ([#1102]) ([#1129]) ([da017e4])
- **lsp:** publish profile load and merge diagnostics ([#1101]) ([#1127])
  ([ae1239b])

### Documentation

- **spec:** remove the directives that have no effect ([#1155]) ([b9fd703]),
  closes [#1155]
- **spec:** state that front matter is YAML only ([#1152]) ([#1160]) ([67ba689])
- **spec:** remove the unimplemented suppression directives ([#1145])
  ([f7d4e9c]), closes [#1145]
- **spec:** index diagnostic families and make the docs gate blocking ([#1138])
  ([2a468b1]), closes [#1138]
- **spec:** list only emitted codes in Part 8 and warn on drift ([#1138])
  ([#1144]) ([f67a57e]), refs [#1138]
- **spec:** add ADR notes and lint-clean the EARS example ([#1120]) ([a341bdf]),
  closes [#1120]
- **spec:** correct statements that the CLI contradicts ([4854793]), refs
  [#1120]
- **repo:** correct the MarkSpec skillset against 0.14.3 ([ccfc785])

### Features

- **core:** accept allowed and profile front matter keys ([#1161]) ([#1166])
  ([b19aae6]), closes [#1161]
- **render:** hide chosen attributes in doc build ([#1134]) ([#1150])
  ([8f13323])
- **repo:** send the source of inherited attributes to the MarkDesk assistant
  prompt ([#1125]) ([#1143]) ([0524ab3])
- **core:** check entry labels against the profile labels vocabulary ([#1104])
  ([#1132]) ([8181e4a])
- **core:** show effective inherited attributes in rendered views ([#1100])
  ([#1126]) ([e6663dd])
- **core:** default attributes from the profile, .markspec.yaml and front matter
  ([#1105]) ([f78be83]), closes [#1097], [#1099]
- **cli:** deliver sync mappings from the profile chain ([#1107]) ([115026c]),
  refs [#1098]

### BREAKING CHANGES

- **core:** the lockfile diagnostics `MSL-L001`, `L002`, `L003`, `L010`, `L011`,
  `L030`, `L031` and `L032` are now `MSL-L301`, `L302`, `L303`, `L310`, `L311`,
  `L330`, `L331` and `L332`. The old codes keep their link-rule and listing
  meanings.
- **cli:** two sync mapping files in one folder that declare the same system are
  now an error (`MSL-S001`). A nested project's mapping now merges with the
  inherited mapping of the same system instead of replacing it ([#1107]).

[0.15.0]: https://github.com/driftsys/markspec/compare/v0.14.3...v0.15.0
[80c6cd7]: https://github.com/driftsys/markspec/commit/80c6cd7
[#1167]: https://github.com/driftsys/markspec/issues/1167
[b19aae6]: https://github.com/driftsys/markspec/commit/b19aae6
[#1166]: https://github.com/driftsys/markspec/issues/1166
[c7abc57]: https://github.com/driftsys/markspec/commit/c7abc57
[#1161]: https://github.com/driftsys/markspec/issues/1161
[#1164]: https://github.com/driftsys/markspec/issues/1164
[149a74c]: https://github.com/driftsys/markspec/commit/149a74c
[#1156]: https://github.com/driftsys/markspec/issues/1156
[f36d788]: https://github.com/driftsys/markspec/commit/f36d788
[#1146]: https://github.com/driftsys/markspec/issues/1146
[543bd6f]: https://github.com/driftsys/markspec/commit/543bd6f
[#1153]: https://github.com/driftsys/markspec/issues/1153
[#1158]: https://github.com/driftsys/markspec/issues/1158
[39f7439]: https://github.com/driftsys/markspec/commit/39f7439
[#1151]: https://github.com/driftsys/markspec/issues/1151
[#1157]: https://github.com/driftsys/markspec/issues/1157
[ad4b327]: https://github.com/driftsys/markspec/commit/ad4b327
[#1131]: https://github.com/driftsys/markspec/issues/1131
[#1147]: https://github.com/driftsys/markspec/issues/1147
[29aeaba]: https://github.com/driftsys/markspec/commit/29aeaba
[#1122]: https://github.com/driftsys/markspec/issues/1122
[#1142]: https://github.com/driftsys/markspec/issues/1142
[595f718]: https://github.com/driftsys/markspec/commit/595f718
[#1137]: https://github.com/driftsys/markspec/issues/1137
[#1141]: https://github.com/driftsys/markspec/issues/1141
[094f3bc]: https://github.com/driftsys/markspec/commit/094f3bc
[#1124]: https://github.com/driftsys/markspec/issues/1124
[#1140]: https://github.com/driftsys/markspec/issues/1140
[41e3c47]: https://github.com/driftsys/markspec/commit/41e3c47
[#1106]: https://github.com/driftsys/markspec/issues/1106
[#1136]: https://github.com/driftsys/markspec/issues/1136
[bc72922]: https://github.com/driftsys/markspec/commit/bc72922
[#1103]: https://github.com/driftsys/markspec/issues/1103
[#1130]: https://github.com/driftsys/markspec/issues/1130
[da017e4]: https://github.com/driftsys/markspec/commit/da017e4
[#1102]: https://github.com/driftsys/markspec/issues/1102
[#1129]: https://github.com/driftsys/markspec/issues/1129
[ae1239b]: https://github.com/driftsys/markspec/commit/ae1239b
[#1101]: https://github.com/driftsys/markspec/issues/1101
[#1127]: https://github.com/driftsys/markspec/issues/1127
[b9fd703]: https://github.com/driftsys/markspec/commit/b9fd703
[#1155]: https://github.com/driftsys/markspec/issues/1155
[67ba689]: https://github.com/driftsys/markspec/commit/67ba689
[#1152]: https://github.com/driftsys/markspec/issues/1152
[#1160]: https://github.com/driftsys/markspec/issues/1160
[f7d4e9c]: https://github.com/driftsys/markspec/commit/f7d4e9c
[#1145]: https://github.com/driftsys/markspec/issues/1145
[2a468b1]: https://github.com/driftsys/markspec/commit/2a468b1
[#1138]: https://github.com/driftsys/markspec/issues/1138
[f67a57e]: https://github.com/driftsys/markspec/commit/f67a57e
[#1144]: https://github.com/driftsys/markspec/issues/1144
[a341bdf]: https://github.com/driftsys/markspec/commit/a341bdf
[#1120]: https://github.com/driftsys/markspec/issues/1120
[4854793]: https://github.com/driftsys/markspec/commit/4854793
[ccfc785]: https://github.com/driftsys/markspec/commit/ccfc785
[8f13323]: https://github.com/driftsys/markspec/commit/8f13323
[#1134]: https://github.com/driftsys/markspec/issues/1134
[#1150]: https://github.com/driftsys/markspec/issues/1150
[0524ab3]: https://github.com/driftsys/markspec/commit/0524ab3
[#1125]: https://github.com/driftsys/markspec/issues/1125
[#1143]: https://github.com/driftsys/markspec/issues/1143
[8181e4a]: https://github.com/driftsys/markspec/commit/8181e4a
[#1104]: https://github.com/driftsys/markspec/issues/1104
[#1132]: https://github.com/driftsys/markspec/issues/1132
[e6663dd]: https://github.com/driftsys/markspec/commit/e6663dd
[#1100]: https://github.com/driftsys/markspec/issues/1100
[#1126]: https://github.com/driftsys/markspec/issues/1126
[f78be83]: https://github.com/driftsys/markspec/commit/f78be83
[#1105]: https://github.com/driftsys/markspec/issues/1105
[#1097]: https://github.com/driftsys/markspec/issues/1097
[#1099]: https://github.com/driftsys/markspec/issues/1099
[115026c]: https://github.com/driftsys/markspec/commit/115026c
[#1107]: https://github.com/driftsys/markspec/issues/1107
[#1098]: https://github.com/driftsys/markspec/issues/1098
[#1165]: https://github.com/driftsys/markspec/issues/1165

## [0.14.3] (2026-11-29)

### Bug Fixes

- **cli:** hint that type names are case-sensitive when no types exist ([#1087])
  ([abee1f1]), closes [#1086]

[0.14.3]: https://github.com/driftsys/markspec/compare/v0.14.2...v0.14.3
[abee1f1]: https://github.com/driftsys/markspec/commit/abee1f1
[#1087]: https://github.com/driftsys/markspec/issues/1087
[#1086]: https://github.com/driftsys/markspec/issues/1086

## [0.14.2] (2026-11-29)

### Bug Fixes

- **lsp:** repair ID completion spacing, self-offer, hover type and bracket
  scaffold ([#1083]) ([5fb9a90]), closes [#1080]
- **lsp:** offer MarkSpec as the Markdown formatter in VS Code ([#1084])
  ([923c9e7]), closes [#1081]
- **cli:** explain how to declare a type when the profile has none ([#1082])
  ([16c6d56]), closes [#1076]
- **cli:** expand directory arguments and fail on unreadable paths ([#1078])
  ([be48a79]), closes [#1073]
- **cli:** print the entry type once in show ([#1077]) ([28e6deb])
- **core:** name the reserved core type count in the MSL-A040 message ([#1072])
  ([195da9c]), closes [#1069]

### Features

- **mcp:** match entry body text in entry_search ([#1079]) ([dd88a63])

[0.14.2]: https://github.com/driftsys/markspec/compare/v0.14.1...v0.14.2
[5fb9a90]: https://github.com/driftsys/markspec/commit/5fb9a90
[#1083]: https://github.com/driftsys/markspec/issues/1083
[#1080]: https://github.com/driftsys/markspec/issues/1080
[923c9e7]: https://github.com/driftsys/markspec/commit/923c9e7
[#1084]: https://github.com/driftsys/markspec/issues/1084
[#1081]: https://github.com/driftsys/markspec/issues/1081
[16c6d56]: https://github.com/driftsys/markspec/commit/16c6d56
[#1082]: https://github.com/driftsys/markspec/issues/1082
[#1076]: https://github.com/driftsys/markspec/issues/1076
[be48a79]: https://github.com/driftsys/markspec/commit/be48a79
[#1078]: https://github.com/driftsys/markspec/issues/1078
[#1073]: https://github.com/driftsys/markspec/issues/1073
[28e6deb]: https://github.com/driftsys/markspec/commit/28e6deb
[#1077]: https://github.com/driftsys/markspec/issues/1077
[195da9c]: https://github.com/driftsys/markspec/commit/195da9c
[#1072]: https://github.com/driftsys/markspec/issues/1072
[#1069]: https://github.com/driftsys/markspec/issues/1069
[dd88a63]: https://github.com/driftsys/markspec/commit/dd88a63
[#1079]: https://github.com/driftsys/markspec/issues/1079

## [0.14.1] (2026-11-29)

### Upgrade notes

- An entry title that is longer than the line width in display columns, but not in code points, used to stay on one line and now wraps ([#1066]). This affects titles with CJK characters, emoji or other wide characters. Until you run `markspec fmt` once, `markspec check` reports `MSL-F010` on such files.
- `markspec fmt` now keeps the space at each edge of a code span that has a space on both edges, when the code span is in a paragraph, heading or table row with an odd number of unpaired backticks ([#1065]). `prim fmt` removes those spaces, so the two formatters disagree on such a block. Pair the backtick, or put `<!-- dprint-ignore -->` before the whole paragraph, heading or table.
- `markspec book build` now exits 2, after it writes the site, when a local image is missing, cannot be read, is not a file or is outside the project ([#1063]). It exits 1, before it writes the site, when copying an image would overwrite an image source. Version 0.14.0 exited 0 in these cases.
- New `fmt` warning `MSL-F014`: a line shaped like `Id:` is in an entry's title continuation or body, outside the trailer ([#1063]). `fmt` then leaves that entry unformatted and stamps no `Id:`. When the entry has no `Id:` in its trailer, `markspec check` reports `MSL-I003`. Move the intended `Id:` into the trailer.

### Bug Fixes

- **core:** measure entry-title width in display columns, so wide-character titles wrap ([#1066]) ([1f198ae]), closes [#1054]
- **core:** keep code-span padding in a block with an unpaired backtick ([#1065]) ([8178fe0]), closes [#1058]
- **cli:** keep entry identity lines and entry bodies when `fmt` reformats Markdown, and render images in `markspec book build` ([#1063]) ([b4f1bd7]), closes [#1056], [#1062], [#761]
- **core:** keep entry nesting when the prose pass formats a plain list item next to an entry ([#1060]) ([2aea700]), closes [#904]

### Documentation

- **spec:** align the specification and guide with the implementation, and name `markspec lock --update=<id>` in the `MSL-L212` cache-drift message ([#1064]) ([7f3a7fc]), closes [#977], [#972], [#924], [#770], [#678], [#813]

[0.14.1]: https://github.com/driftsys/markspec/compare/v0.14.0...v0.14.1
[2aea700]: https://github.com/driftsys/markspec/commit/2aea700
[b4f1bd7]: https://github.com/driftsys/markspec/commit/b4f1bd7
[8178fe0]: https://github.com/driftsys/markspec/commit/8178fe0
[1f198ae]: https://github.com/driftsys/markspec/commit/1f198ae
[7f3a7fc]: https://github.com/driftsys/markspec/commit/7f3a7fc
[#1060]: https://github.com/driftsys/markspec/issues/1060
[#1063]: https://github.com/driftsys/markspec/issues/1063
[#1064]: https://github.com/driftsys/markspec/issues/1064
[#1065]: https://github.com/driftsys/markspec/issues/1065
[#1066]: https://github.com/driftsys/markspec/issues/1066
[#904]: https://github.com/driftsys/markspec/issues/904
[#1056]: https://github.com/driftsys/markspec/issues/1056
[#1062]: https://github.com/driftsys/markspec/issues/1062
[#761]: https://github.com/driftsys/markspec/issues/761
[#1058]: https://github.com/driftsys/markspec/issues/1058
[#1054]: https://github.com/driftsys/markspec/issues/1054
[#977]: https://github.com/driftsys/markspec/issues/977
[#972]: https://github.com/driftsys/markspec/issues/972
[#924]: https://github.com/driftsys/markspec/issues/924
[#770]: https://github.com/driftsys/markspec/issues/770
[#678]: https://github.com/driftsys/markspec/issues/678
[#813]: https://github.com/driftsys/markspec/issues/813

## [0.14.0] (2026-11-28)

### Upgrade notes

- Run `markspec fmt` once after you upgrade. `fmt` now wraps entry titles at the line width, as `prim fmt` does ([#1050]); reads the line width and the line ending from `.editorconfig` ([#999]); and adds a missing final newline ([#988]). Until you run it, `markspec check` reports `MSL-F010` (error) on files that an earlier version formatted.
- Run `markspec lock` once in a project that uses the bundled default profile. A `markspec.lock` written by an earlier version records `sha256:0` for `@markspec/profile-default`, so `markspec lock --check` and `markspec compile --frozen` now fail with `MSL-L210` ([#986]).
- Bare `markspec check` now runs every prose rule on entries that only a profile `display-id-pattern` types, as `markspec lint` already did ([#1049]). When such an entry has a prose warning, for example `MSL-Q300`, bare `check` now exits 2 instead of 0.
- `MSL-M061` and `MSL-Q201` now also apply to profile types that extend `Requirement` ([#1037], [#1049]). Existing projects can get more info diagnostics. Info diagnostics do not change the exit code.
- A trace-key line at the end of an entry body that is not a valid attribute line, such as `Satisfies : STK_0001` or `Satisfies:STK_0001`, is now `MSL-P021` (error), because it creates no trace link ([#1057]). This also reports a last body line in French typography that starts with a trace key spelled as in a trailer, such as `Tests : voir le plan`; reword that line.
- `MSL-P021` and `MSL-P022` are no longer reported for a trailer-like line that the parser keeps in the body, such as a wrapped last line `below:` or `brake_mode: high` directly under prose ([#1053]). A line whose key is a trace key is still reported, as `MSL-P020`, or as `MSL-P021` when the key has a space before the colon; an `Id : X` line is still reported as `MSL-I009`.
- New warning `MSL-P025`: an `Id:` trailer is followed by other content in the same entry, such as a paragraph or a list item ([#1000], [#1059]). It replaces the `MSL-P020` error for this shape, also for a git-style or tab-indented `Id:` paragraph and for an `Id:` run directly under prose. `fmt` leaves such an entry unchanged instead of adding a second `Id:`, and MarkDesk refuses to edit it. `check` still fails for such an entry with `MSL-I003`, because the `Id:` is not read; move the content above the trailer. On an indented trailer, an earlier `fmt` put the original `Id:` line in a code fence and added a new `Id:` below; `check` does not report that result, so look for `Id:` lines inside code fences.
- For a type whose numbered `display-id-pattern` has a `{scope}` placeholder, such as `SRS_{scope}_{n:04d}`, `markspec next-id`, `markspec create` and `markspec insert` now need `--scope <value>` ([#1042], [#1046]). Without it they exit 1, where an earlier version wrote an ID that held the literal text `{scope}`.
- `markspec insert` now reads every file of the target file's project before it picks the next display ID, not only the target file ([#1055]). It now exits 1 and writes nothing when a file of that project cannot be read or when that project's `.markspec.yaml` is malformed.
- A relative `extends:` in an npm-fetched profile that leaves the package directory now fails with `PROFILE-LOAD-001` ([#1016]). Publish the parent profile as its own package and extend it with an `npm:` specifier.

### Features

- **core:** wrap entry titles at the line width and check prim parity in CI ([#1050]) ([f9fc4b7]), closes [#984]
- **core:** add the rfc8174 modal-keywords casing value ([#1030]) ([8121061]), closes [#1003]
- **core:** read Markdown line width and line endings from .editorconfig ([#999]) ([25714b4]), refs [#984]

### Bug Fixes

- **core:** never stamp a second Id for a tab-indented trailer ([#1059]) ([eb25431]), closes [#998], [#1052]
- **core:** report a trace-key line with a space before the colon ([#1057]) ([9bbc112]), closes [#1051]
- **cli:** read the whole project before insert mints a display ID ([#1055]) ([0c9b912]), closes [#1047]
- **core:** keep a trailer-like body line out of MSL-P021 and MSL-P022 ([#1053]) ([a149db1]), closes [#1034]
- **core:** report MSL-Q201 for profile subtypes of Requirement ([#1049]) ([5ab4086]), closes [#1039]
- **cli:** never mint an existing display ID for a glued {scope} pattern ([#1046]) ([ba3b90d]), closes [#1041]
- **cli:** mint display IDs per scope for {scope} patterns ([#1042]) ([072911b]), closes [#1038]
- **repo:** limit untrusted-workspace support and cache the MCP walk scope ([#1045]) ([db85b66]), closes [#1004]
- **core:** drop whitespace-only lines before the trailer from the body ([#1044]) ([8fc0613]), closes [#1022]
- **core:** reach the final modal keyword casing in one fmt pass ([#1043]) ([370815a]), closes [#1031]
- **core:** keep a glossary term that contains a keyword whole in MSL-Q500 ([#1040]) ([b679a3e]), closes [#1028]
- **core:** indent every list item block to the item content column ([#1036]) ([f8ddb4d]), closes [#1033]
- **core:** report MSL-M061 for profile subtypes of Requirement ([#1037]) ([673fed8]), closes [#1024]
- **core:** skip inline code and link syntax in prose lint rules ([#1035]) ([1523c49]), closes [#1029]
- **core:** keep a list item's unknown first block on the marker line ([#1032]) ([f72bf0c]), closes [#1026]
- **core:** skip inline code and link syntax in modal and EARS tokens ([#1027]) ([46686d9]), closes [#1017]
- **core:** keep reference labels and case table cells in fmt modal casing ([#1025]) ([8a8cff6]), closes [#1014], [#1015]
- **core:** keep a definition list through the fmt prose pass ([#1023]) ([04e4a70]), closes [#1010]
- **core:** keep U+FEFF and U+00A0 around free-text attribute values ([#1019]) ([6a85918]), closes [#990]
- **core:** keep link URLs, autolinks and images in fmt modal casing ([#1018]) ([e7174c6]), closes [#1009]
- **core:** reject a relative extends that leaves an npm profile package ([#1016]) ([3ce5a6a]), closes [#1006]
- **core:** keep caption, figure, math and code fence text in fmt ([#1013]) ([ac311b4]), closes [#1008]
- **core:** resolve relative extends of a git-fetched profile in its repo ([#1007]) ([e329522]), closes [#1002]
- **core:** accept the feature to gherkin fence rewrite in the fmt text-loss guard ([#1012]) ([b215108]), closes [#1011]
- **core:** keep every line of a paragraph with an escaped colon in fmt ([#1005]) ([23edc50]), closes [#989]
- **cli:** warn when an explicit file's project config is hidden ([#981]) ([2d23a8e])
- **core:** bound MCP discovery and expand the extension's executable path ([#980]) ([e8ab737]), refs [#695]
- **core:** honour modal-keywords.casing: preserve in fmt and MSL-M060 ([#991]) ([45ddd9a]), refs [#979]
- **core:** warn when content follows an entry's trailer ([#1000]) ([1a680ef]), closes [#985]
- **core:** exempt core relation keys from MSL-A005 ([#997]) ([246178a]), closes [#971]
- **lsp:** ignore IDs inside scenario locators in hover, highlights and rename ([#994]) ([6653c7c]), closes [#930]
- **core:** add final newline and keep md fences formatted by fmt ([#988]) ([3fde72b]), refs [#984]
- **core:** report an Id-like trailer line instead of stamping a second Id ([#993]) ([795ab83]), closes [#935]
- **core:** keep an entry's own trailer next to a nested entry ([#987]) ([c434790]), closes [#928]
- **core:** hash the embedded default profile instead of reading a file ([#986]) ([c1c448d]), closes [#921]
- **cli:** keep the Deno cache when e2e tests override HOME ([#983]) ([0b32099]), closes [#982]

### Documentation

- **spec:** keep one fmt form for externally owned entries ([#1048]) ([eb53058]), closes [#992]
- **core:** list npm specifiers in the profile chain module comment ([#1020]) ([acd397e])

[0.14.0]: https://github.com/driftsys/markspec/compare/v0.13.0...v0.14.0
[f9fc4b7]: https://github.com/driftsys/markspec/commit/f9fc4b7
[#1050]: https://github.com/driftsys/markspec/issues/1050
[#984]: https://github.com/driftsys/markspec/issues/984
[8121061]: https://github.com/driftsys/markspec/commit/8121061
[#1030]: https://github.com/driftsys/markspec/issues/1030
[#1003]: https://github.com/driftsys/markspec/issues/1003
[25714b4]: https://github.com/driftsys/markspec/commit/25714b4
[#999]: https://github.com/driftsys/markspec/issues/999
[eb25431]: https://github.com/driftsys/markspec/commit/eb25431
[#1059]: https://github.com/driftsys/markspec/issues/1059
[#998]: https://github.com/driftsys/markspec/issues/998
[#1052]: https://github.com/driftsys/markspec/issues/1052
[9bbc112]: https://github.com/driftsys/markspec/commit/9bbc112
[#1057]: https://github.com/driftsys/markspec/issues/1057
[#1051]: https://github.com/driftsys/markspec/issues/1051
[0c9b912]: https://github.com/driftsys/markspec/commit/0c9b912
[#1055]: https://github.com/driftsys/markspec/issues/1055
[#1047]: https://github.com/driftsys/markspec/issues/1047
[a149db1]: https://github.com/driftsys/markspec/commit/a149db1
[#1053]: https://github.com/driftsys/markspec/issues/1053
[#1034]: https://github.com/driftsys/markspec/issues/1034
[5ab4086]: https://github.com/driftsys/markspec/commit/5ab4086
[#1049]: https://github.com/driftsys/markspec/issues/1049
[#1039]: https://github.com/driftsys/markspec/issues/1039
[ba3b90d]: https://github.com/driftsys/markspec/commit/ba3b90d
[#1046]: https://github.com/driftsys/markspec/issues/1046
[#1041]: https://github.com/driftsys/markspec/issues/1041
[072911b]: https://github.com/driftsys/markspec/commit/072911b
[#1042]: https://github.com/driftsys/markspec/issues/1042
[#1038]: https://github.com/driftsys/markspec/issues/1038
[db85b66]: https://github.com/driftsys/markspec/commit/db85b66
[#1045]: https://github.com/driftsys/markspec/issues/1045
[#1004]: https://github.com/driftsys/markspec/issues/1004
[8fc0613]: https://github.com/driftsys/markspec/commit/8fc0613
[#1044]: https://github.com/driftsys/markspec/issues/1044
[#1022]: https://github.com/driftsys/markspec/issues/1022
[370815a]: https://github.com/driftsys/markspec/commit/370815a
[#1043]: https://github.com/driftsys/markspec/issues/1043
[#1031]: https://github.com/driftsys/markspec/issues/1031
[b679a3e]: https://github.com/driftsys/markspec/commit/b679a3e
[#1040]: https://github.com/driftsys/markspec/issues/1040
[#1028]: https://github.com/driftsys/markspec/issues/1028
[f8ddb4d]: https://github.com/driftsys/markspec/commit/f8ddb4d
[#1036]: https://github.com/driftsys/markspec/issues/1036
[#1033]: https://github.com/driftsys/markspec/issues/1033
[673fed8]: https://github.com/driftsys/markspec/commit/673fed8
[#1037]: https://github.com/driftsys/markspec/issues/1037
[#1024]: https://github.com/driftsys/markspec/issues/1024
[1523c49]: https://github.com/driftsys/markspec/commit/1523c49
[#1035]: https://github.com/driftsys/markspec/issues/1035
[#1029]: https://github.com/driftsys/markspec/issues/1029
[f72bf0c]: https://github.com/driftsys/markspec/commit/f72bf0c
[#1032]: https://github.com/driftsys/markspec/issues/1032
[#1026]: https://github.com/driftsys/markspec/issues/1026
[46686d9]: https://github.com/driftsys/markspec/commit/46686d9
[#1027]: https://github.com/driftsys/markspec/issues/1027
[#1017]: https://github.com/driftsys/markspec/issues/1017
[8a8cff6]: https://github.com/driftsys/markspec/commit/8a8cff6
[#1025]: https://github.com/driftsys/markspec/issues/1025
[#1014]: https://github.com/driftsys/markspec/issues/1014
[#1015]: https://github.com/driftsys/markspec/issues/1015
[04e4a70]: https://github.com/driftsys/markspec/commit/04e4a70
[#1023]: https://github.com/driftsys/markspec/issues/1023
[#1010]: https://github.com/driftsys/markspec/issues/1010
[6a85918]: https://github.com/driftsys/markspec/commit/6a85918
[#1019]: https://github.com/driftsys/markspec/issues/1019
[#990]: https://github.com/driftsys/markspec/issues/990
[e7174c6]: https://github.com/driftsys/markspec/commit/e7174c6
[#1018]: https://github.com/driftsys/markspec/issues/1018
[#1009]: https://github.com/driftsys/markspec/issues/1009
[3ce5a6a]: https://github.com/driftsys/markspec/commit/3ce5a6a
[#1016]: https://github.com/driftsys/markspec/issues/1016
[#1006]: https://github.com/driftsys/markspec/issues/1006
[ac311b4]: https://github.com/driftsys/markspec/commit/ac311b4
[#1013]: https://github.com/driftsys/markspec/issues/1013
[#1008]: https://github.com/driftsys/markspec/issues/1008
[e329522]: https://github.com/driftsys/markspec/commit/e329522
[#1007]: https://github.com/driftsys/markspec/issues/1007
[#1002]: https://github.com/driftsys/markspec/issues/1002
[b215108]: https://github.com/driftsys/markspec/commit/b215108
[#1012]: https://github.com/driftsys/markspec/issues/1012
[#1011]: https://github.com/driftsys/markspec/issues/1011
[23edc50]: https://github.com/driftsys/markspec/commit/23edc50
[#1005]: https://github.com/driftsys/markspec/issues/1005
[#989]: https://github.com/driftsys/markspec/issues/989
[2d23a8e]: https://github.com/driftsys/markspec/commit/2d23a8e
[#981]: https://github.com/driftsys/markspec/issues/981
[e8ab737]: https://github.com/driftsys/markspec/commit/e8ab737
[#980]: https://github.com/driftsys/markspec/issues/980
[#695]: https://github.com/driftsys/markspec/issues/695
[45ddd9a]: https://github.com/driftsys/markspec/commit/45ddd9a
[#991]: https://github.com/driftsys/markspec/issues/991
[#979]: https://github.com/driftsys/markspec/issues/979
[1a680ef]: https://github.com/driftsys/markspec/commit/1a680ef
[#1000]: https://github.com/driftsys/markspec/issues/1000
[#985]: https://github.com/driftsys/markspec/issues/985
[246178a]: https://github.com/driftsys/markspec/commit/246178a
[#997]: https://github.com/driftsys/markspec/issues/997
[#971]: https://github.com/driftsys/markspec/issues/971
[6653c7c]: https://github.com/driftsys/markspec/commit/6653c7c
[#994]: https://github.com/driftsys/markspec/issues/994
[#930]: https://github.com/driftsys/markspec/issues/930
[3fde72b]: https://github.com/driftsys/markspec/commit/3fde72b
[#988]: https://github.com/driftsys/markspec/issues/988
[795ab83]: https://github.com/driftsys/markspec/commit/795ab83
[#993]: https://github.com/driftsys/markspec/issues/993
[#935]: https://github.com/driftsys/markspec/issues/935
[c434790]: https://github.com/driftsys/markspec/commit/c434790
[#987]: https://github.com/driftsys/markspec/issues/987
[#928]: https://github.com/driftsys/markspec/issues/928
[c1c448d]: https://github.com/driftsys/markspec/commit/c1c448d
[#986]: https://github.com/driftsys/markspec/issues/986
[#921]: https://github.com/driftsys/markspec/issues/921
[0b32099]: https://github.com/driftsys/markspec/commit/0b32099
[#983]: https://github.com/driftsys/markspec/issues/983
[#982]: https://github.com/driftsys/markspec/issues/982
[eb53058]: https://github.com/driftsys/markspec/commit/eb53058
[#1048]: https://github.com/driftsys/markspec/issues/1048
[#992]: https://github.com/driftsys/markspec/issues/992
[acd397e]: https://github.com/driftsys/markspec/commit/acd397e
[#1020]: https://github.com/driftsys/markspec/issues/1020

## [0.13.0] (2026-11-16)

### Upgrade notes

- Re-pin every `dependencies:` upstream once with
  `markspec lock --update=<id>`. The snapshot no longer includes validator
  diagnostics ([#963]), so every dependency pin recorded by an earlier version
  stops matching a fresh compile. While the dependency cache is intact, the old
  pin keeps working. Without the cache (a fresh clone or a CI checkout),
  `markspec check` fails with `MSL-L212`, and plain `markspec lock` only warns
  `MSL-L213` and keeps the old pin. Bare `markspec lock --update` also
  re-resolves every `references:` upstream and moves those pins; their hashes
  did not change.

### Documentation

- **spec:** align relations, types and attributes with core ([#975]) ([ed3e3e1]), closes [#957]
- **docs:** describe per-project groups for bare check in nested projects ([#974]) ([828b3d4]), closes [#964]
- **spec:** align Tests targets and the core-relations table with core ([#959]) ([145c1e2]), closes [#948]
- stop telling authors to write the generated Verified-by link ([#949]) ([309d6f8]), refs [#946]
- Gherkin spec section, AST section and guide chapter ([#945]) ([4bf064a])
- **spec:** fix the locator example in relations.md ([#922]) ([983580a]), closes [#918]
- **docs:** add ADR-036, MCP write tools only propose ([#911]) ([f013e67]), refs [#63]

### Features

- **lsp:** link Source file paths as document links ([#973]) ([d85d251]), closes [#961]
- **lsp:** quick fixes for .feature files ([#953]) ([2b76028]), refs [#943]
- **lsp:** register .feature files and Gherkin highlighting in VS Code ([#942]) ([44fc75f]), closes [#941]
- **lsp:** support .feature files in the language server ([#940]) ([5a76243]), closes [#939]
- **core:** read MarkSpec entries from .feature files ([#936]) ([cedda3a])
- **core:** give embedded Gherkin blocks a role from the host entry type ([#934]) ([09d6ffa])
- **core:** derive the Gherkin procedure view and warn on steps without a result ([#933]) ([3be49fe])
- **core:** parse fenced Gherkin blocks into an AST ([#931]) ([ea994ab])
- **core:** scenario locators on Satisfies and Verifies ([#929]) ([d6510f4]), refs [#924]
- **core:** accept git-style trailer blocks ([#927]) ([b5f7804]), closes [#914]

### Bug Fixes

- **core:** exclude validator diagnostics from the upstream snapshot hash ([#970]) ([f89830b]), closes [#963]
- **lsp:** bound the A030 and T020 quick fixes to the diagnosed entry's trailer block ([#969]) ([4c35b44]), closes [#965]
- **core:** accept Generated-from in core-only check ([#968]) ([f59a8be]), closes [#958]
- **lsp:** keep a file created after startup in the index when its buffer closes ([#967]) ([007325e])
- **core:** run the validator pipeline in compile for MCP validate and export ([#966]) ([b42a139]), fixes [#950]
- **lsp:** bound Markdown quick fixes to the diagnosed entry's trailer block ([#962]) ([02a6ab6]), closes [#952]
- **lsp:** treat Verifies, not the generated Verified-by, as the authored link ([#960]) ([1016f38])
- **lsp:** publish the pipeline's traceability diagnostics ([#951]) ([118bb19]), closes [#938]
- **core:** keep trailing Key: value prose in the entry body ([#923]) ([7689e33]), closes [#916]
- **cli:** grant network access and stage the Typst package in the compiled binary ([#920]) ([fea554b]), closes [#919], [#917]

[0.13.0]: https://github.com/driftsys/markspec/compare/v0.12.1...v0.13.0
[ed3e3e1]: https://github.com/driftsys/markspec/commit/ed3e3e1
[#975]: https://github.com/driftsys/markspec/issues/975
[#957]: https://github.com/driftsys/markspec/issues/957
[828b3d4]: https://github.com/driftsys/markspec/commit/828b3d4
[#974]: https://github.com/driftsys/markspec/issues/974
[#964]: https://github.com/driftsys/markspec/issues/964
[145c1e2]: https://github.com/driftsys/markspec/commit/145c1e2
[#959]: https://github.com/driftsys/markspec/issues/959
[#948]: https://github.com/driftsys/markspec/issues/948
[309d6f8]: https://github.com/driftsys/markspec/commit/309d6f8
[#949]: https://github.com/driftsys/markspec/issues/949
[#946]: https://github.com/driftsys/markspec/issues/946
[4bf064a]: https://github.com/driftsys/markspec/commit/4bf064a
[#945]: https://github.com/driftsys/markspec/issues/945
[983580a]: https://github.com/driftsys/markspec/commit/983580a
[#922]: https://github.com/driftsys/markspec/issues/922
[#918]: https://github.com/driftsys/markspec/issues/918
[f013e67]: https://github.com/driftsys/markspec/commit/f013e67
[#911]: https://github.com/driftsys/markspec/issues/911
[#63]: https://github.com/driftsys/markspec/issues/63
[d85d251]: https://github.com/driftsys/markspec/commit/d85d251
[#973]: https://github.com/driftsys/markspec/issues/973
[#961]: https://github.com/driftsys/markspec/issues/961
[2b76028]: https://github.com/driftsys/markspec/commit/2b76028
[#953]: https://github.com/driftsys/markspec/issues/953
[#943]: https://github.com/driftsys/markspec/issues/943
[44fc75f]: https://github.com/driftsys/markspec/commit/44fc75f
[#942]: https://github.com/driftsys/markspec/issues/942
[#941]: https://github.com/driftsys/markspec/issues/941
[5a76243]: https://github.com/driftsys/markspec/commit/5a76243
[#940]: https://github.com/driftsys/markspec/issues/940
[#939]: https://github.com/driftsys/markspec/issues/939
[cedda3a]: https://github.com/driftsys/markspec/commit/cedda3a
[#936]: https://github.com/driftsys/markspec/issues/936
[09d6ffa]: https://github.com/driftsys/markspec/commit/09d6ffa
[#934]: https://github.com/driftsys/markspec/issues/934
[3be49fe]: https://github.com/driftsys/markspec/commit/3be49fe
[#933]: https://github.com/driftsys/markspec/issues/933
[ea994ab]: https://github.com/driftsys/markspec/commit/ea994ab
[#931]: https://github.com/driftsys/markspec/issues/931
[d6510f4]: https://github.com/driftsys/markspec/commit/d6510f4
[#929]: https://github.com/driftsys/markspec/issues/929
[#924]: https://github.com/driftsys/markspec/issues/924
[b5f7804]: https://github.com/driftsys/markspec/commit/b5f7804
[#927]: https://github.com/driftsys/markspec/issues/927
[#914]: https://github.com/driftsys/markspec/issues/914
[f89830b]: https://github.com/driftsys/markspec/commit/f89830b
[#970]: https://github.com/driftsys/markspec/issues/970
[#963]: https://github.com/driftsys/markspec/issues/963
[4c35b44]: https://github.com/driftsys/markspec/commit/4c35b44
[#969]: https://github.com/driftsys/markspec/issues/969
[#965]: https://github.com/driftsys/markspec/issues/965
[f59a8be]: https://github.com/driftsys/markspec/commit/f59a8be
[#968]: https://github.com/driftsys/markspec/issues/968
[#958]: https://github.com/driftsys/markspec/issues/958
[007325e]: https://github.com/driftsys/markspec/commit/007325e
[#967]: https://github.com/driftsys/markspec/issues/967
[b42a139]: https://github.com/driftsys/markspec/commit/b42a139
[#966]: https://github.com/driftsys/markspec/issues/966
[#950]: https://github.com/driftsys/markspec/issues/950
[02a6ab6]: https://github.com/driftsys/markspec/commit/02a6ab6
[#962]: https://github.com/driftsys/markspec/issues/962
[#952]: https://github.com/driftsys/markspec/issues/952
[1016f38]: https://github.com/driftsys/markspec/commit/1016f38
[#960]: https://github.com/driftsys/markspec/issues/960
[118bb19]: https://github.com/driftsys/markspec/commit/118bb19
[#951]: https://github.com/driftsys/markspec/issues/951
[#938]: https://github.com/driftsys/markspec/issues/938
[7689e33]: https://github.com/driftsys/markspec/commit/7689e33
[#923]: https://github.com/driftsys/markspec/issues/923
[#916]: https://github.com/driftsys/markspec/issues/916
[fea554b]: https://github.com/driftsys/markspec/commit/fea554b
[#920]: https://github.com/driftsys/markspec/issues/920
[#919]: https://github.com/driftsys/markspec/issues/919
[#917]: https://github.com/driftsys/markspec/issues/917

## [0.12.1] (2026-11-11)

### Bug Fixes

- **cli:** fail lock on a malformed inherited sync mapping ([#908])
  ([c988ec1]), closes [#873]
- **lsp:** apply the enclosing project's .gitignore to nested projects ([#905])
  ([ee310e1]), closes [#874]
- **core:** normalize a tab after an entry list marker only when safe ([#903])
  ([5c10fd5]), closes [#875]
- **core:** apply a nested project's exclude negations in discovery ([#902])
  ([4cf1d8f]), closes [#885]
- **core:** align config schemas and loaders ([#900]) ([dc9d95d]), refs [#880]
- **book:** share one display-ID grammar with the LSP ([#896]) ([bba6f79]),
  closes [#832]
- **core:** suppress cross-entry typl codes on file-local check ([#895])
  ([654c20d]), closes [#807]
- **repo:** close MarkDesk test gaps ([#894]) ([c00db7d]), refs [#836]

### Stricter checks

- `project.yaml` loading now rejects every value that the org schema rejects
  ([#900]). A file that loaded in 0.12.0 can now fail to load.
- `markspec lock` now fails when an inherited sync mapping is malformed
  ([#908]).
- `markspec fmt` no longer rewrites a tab after an entry list marker when the
  rewrite changes the parsed document. It leaves the entry unchanged and
  reports the new diagnostic MSL-F013; `markspec check` reports the same entry
  as drift ([#903]).

[0.12.1]: https://github.com/driftsys/markspec/compare/v0.12.0...v0.12.1
[c988ec1]: https://github.com/driftsys/markspec/commit/c988ec1
[#908]: https://github.com/driftsys/markspec/issues/908
[#873]: https://github.com/driftsys/markspec/issues/873
[#874]: https://github.com/driftsys/markspec/issues/874
[ee310e1]: https://github.com/driftsys/markspec/commit/ee310e1
[#905]: https://github.com/driftsys/markspec/issues/905
[5c10fd5]: https://github.com/driftsys/markspec/commit/5c10fd5
[#903]: https://github.com/driftsys/markspec/issues/903
[#875]: https://github.com/driftsys/markspec/issues/875
[4cf1d8f]: https://github.com/driftsys/markspec/commit/4cf1d8f
[#902]: https://github.com/driftsys/markspec/issues/902
[#885]: https://github.com/driftsys/markspec/issues/885
[dc9d95d]: https://github.com/driftsys/markspec/commit/dc9d95d
[#900]: https://github.com/driftsys/markspec/issues/900
[#880]: https://github.com/driftsys/markspec/issues/880
[bba6f79]: https://github.com/driftsys/markspec/commit/bba6f79
[#896]: https://github.com/driftsys/markspec/issues/896
[#832]: https://github.com/driftsys/markspec/issues/832
[654c20d]: https://github.com/driftsys/markspec/commit/654c20d
[#895]: https://github.com/driftsys/markspec/issues/895
[#807]: https://github.com/driftsys/markspec/issues/807
[c00db7d]: https://github.com/driftsys/markspec/commit/c00db7d
[#894]: https://github.com/driftsys/markspec/issues/894
[#836]: https://github.com/driftsys/markspec/issues/836

## [0.12.0] (2026-11-08)

### Refactoring

- **core:** share the corpus-entry predicate and corpus post-pass ([#893])
  ([02e3cd7]), closes 711.
- **core:** remove the unused source-file formatter ([#891]) ([d322709]), closes
  878.

### Bug Fixes

- **repo:** verify the install checksum with sha256sum when shasum is missing
  ([#892]) ([9ff5c77]), closes 713.
- **core:** report lockfile edge drift and a malformed lockfile the same way
  everywhere ([#890]) ([f9363de]), closes 707., 708.
- **cli:** load the Markdown formatter in fmt only when a Markdown file is in
  scope ([#888]) ([0f893ab]), closes 712.
- **core:** take fenced code regions from the CommonMark parser ([#887])
  ([4a44d85]), closes 705.
- **core:** apply exclude: after every .gitignore in project discovery ([#886])
  ([464919d]), closes 703.
- **core:** treat generated-origin keys as prose in the misplaced-trailer check
  ([#884]) ([c07fc81]), closes 706.
- **core:** report an unreadable project file instead of skipping it ([#883])
  ([f53b7b1]), closes 702.

The shared collector silently left out a file it
  could not read, so
lock, compile --frozen, fmt and doctor could work from an
  incomplete
file set. It now throws an error that names the file.
- **lsp:** reject a rename request from inside a fenced code block ([#882])
  ([6964225]), closes 704.

onPrepareRename rejected a cursor in a fence, but
  onRenameRequest did
not, so a client that skips prepareRename could rename
  real IDs from an
illustrative example. Both paths now apply the same guard
  through the
pure helper displayIdForRename.
- **core:** align the .markspec.yaml schema with the exclude loader ([#881])
  ([d91f5fe]), closes 709.
- **repo:** cover desk revalidation gaps ([#879]) ([28a4fd2])
- **core:** keep a lazy continuation line and the trailer of an entry together
  ([#877]) ([dbd2f18]), closes 859.
- **core:** keep the entry body and trailer inside a list item with a wide
  marker ([#876]) ([06d9937]), closes 865., refs 865.
- **cli:** lock and sync find the project root like check ([#871]) ([ac4f781]),
  closes 860.
- **mcp:** apply the entry_search limit across all projects ([#869])
  ([3bb7d36]), closes 851.
- **cli:** apply the enclosing project's .gitignore when walking nested projects
  ([#867]) ([4f3219c])
- **cli:** resolve the project of each file like the LSP and MCP server ([#864])
  ([289f841])
- **mcp:** retry project discovery after a startup failure ([#858]) ([9677ae7]),
  closes 855.
- **cli:** refresh the desk navigator tree when files change on disk ([#846])
  ([b4f8758])
- **lsp:** resolve the project from each document, not only the workspace root
  ([#844]) ([f4c3d06]), closes 840. Closes #694.

The LSP server held one copy
  of project state, loaded once from the
editor's workspace root. A workspace
  opened on a parent folder of
several projects loaded no profile, so every
  profile-declared attribute
was reported as MSL-R010 (#840). A workspace opened
  below the folder
that holds .markspec.yaml, with no project.yaml, never walked
  up and
also loaded no profile (#694).

Per-project state now lives in
  ProjectContext (lsp/project_context.ts):
config, tool config, profile,
  lockfile, index, delivered and upstream
corpus bookkeeping, cached
  diagnostics, and the watched-file reload
logic. The corpus seeding order and
  its comments are unchanged.

ProjectRegistry (lsp/project_registry.ts) holds
  one context per config
root. The primary root is the nearest .markspec.yaml at
  or above the
workspace root, else the nearest project.yaml, else the
  workspace
root. Every .markspec.yaml below the primary root (gitignore-aware)
  is
a nested project. A file belongs only to its nearest project, so a
parent
  project does not index a nested project's files. A document
outside every
  known project walks up to its own config when it opens.

Every per-document
  handler and the document sync events route through
the registry. Workspace
  symbol search covers all projects. A change to
.markspec.yaml, project.yaml or
  markspec.lock reloads only the owning
project; creating or deleting a
  .markspec.yaml re-discovers all
projects. markspec/indexed reports totals;
  markspec/version uses the
primary project's lockfile; markspec/profile answers
  for the optional
uri parameter; markspec/profileChanged carries the project
  root URI in
a new root field.

When the primary root lies above the workspace
  folder, the server also
registers an LSP 3.17 RelativePattern watcher for that
  root's config
files, because the plain glob watchers only cover the workspace
  folder.
Re-registrations of that watcher run one at a time, so a rebuild
  during
the startup registration cannot leave a second registration behind.
A
  context that a rebuild discarded never sends diagnostics or
notifications
  again.
- **repo:** refresh the MarkDesk navigator tree when the window gets focus
  ([#849]) ([a968fee]), closes 842.
- **cli:** revalidate rendered desk documents after edits on disk ([#841])
  ([adc187a]), closes 833.

The MarkDesk document pane cached each rendered
  document for the whole
product session, so an edit made outside MarkDesk did
  not show until the
product was opened again.

GET /api/v1/documents now sends
  a strong ETag: a SHA-256 digest of every
input of the render (API version,
  path, the file's entry IDs, the known
display IDs that occur in the text, and
  the text). A request whose
If-None-Match names the current tag gets 304 with
  no body, and the server
skips the render. The CORS preflight allows
  If-None-Match, and responses
expose ETag. The change is additive, so
  apiVersion stays 3.

The UI keeps each render with its ETag and revalidates it
  when the
selection changes and when the window receives focus. A 304 keeps
  the
shown view and its scroll position.
- **cli:** return the desk product tree as nodes and edges ([#829]) ([ee5c91e]),
  closes 823., refs 823., 823.
- **cli:** answer CORS preflight and enforce an Origin allowlist in the desk API
  ([#828]) ([375ecf5]), closes 824., refs 824., 824.
- **core:** locate MSL-P021/P022 on the offending trailer line ([2f2ba5a])
- **repo:** quote the SessionStart hook path ([dac7d6c])
- **core:** repair empty trailer placeholders in fmt; drop them from templates
  ([#818]) ([e698de8])
- **core:** ignore inline code spans in MSL-B043 raw-HTML check ([bc5001d])
- **core:** resolve profile type before per-type attribute checks ([d61d2db])
- **docs:** render the home icon as inline SVG, not a font-icon class
  ([c380f0b])
- **docs:** stop scoping the home-icon script to mdBook's menu-bar id
  ([6ccaef1])

### Documentation

- **mcp:** say which MCP tools do not answer per project ([#872]) ([d82e7fa]),
  closes 870.
- **docs:** stop claiming the CLI resolves projects like the LSP ([#862])
  ([87f61d6])
- **docs:** document MarkDesk in README, CONTRIBUTING and AGENTS ([#848])
  ([729c5bf])
- **docs:** remove remaining ADR hyperlinks from public docs, pin CI's mdBook
  ([6d094d1])
- **docs:** remove broken guide<->extensions cross-book links ([e540dc4])
- **docs:** split typl/uxil reference into a new Extensions book, add home nav
  ([655d2da])

### Features

- **repo:** propose and accept one entry body from the MarkDesk assistant
  ([#863]) ([44711c6])
- **mcp:** serve every project found below the start folder ([#854]) ([3a0c162])
- **repo:** add MarkDesk assistant setup ([#839]) ([a9c8951]), refs 831., 831.
- **repo:** add MarkDesk shell with open and read paths ([#830]) ([ae39707]),
  closes 825.
- **cli:** bootstrap MarkDesk with ADR-035, app tokens, and desk API spike
  ([7ab8391])
- **lsp:** add quick fix removing empty-valued trailer for MSL-P021 ([9a80842])

[0.12.0]: https://github.com/driftsys/markspec/compare/v0.11.0...v0.12.0
[02e3cd7]: https://github.com/driftsys/markspec/commit/02e3cd7
[#893]: https://github.com/driftsys/markspec/issues/893
[d322709]: https://github.com/driftsys/markspec/commit/d322709
[#891]: https://github.com/driftsys/markspec/issues/891
[9ff5c77]: https://github.com/driftsys/markspec/commit/9ff5c77
[#892]: https://github.com/driftsys/markspec/issues/892
[f9363de]: https://github.com/driftsys/markspec/commit/f9363de
[#890]: https://github.com/driftsys/markspec/issues/890
[0f893ab]: https://github.com/driftsys/markspec/commit/0f893ab
[#888]: https://github.com/driftsys/markspec/issues/888
[4a44d85]: https://github.com/driftsys/markspec/commit/4a44d85
[#887]: https://github.com/driftsys/markspec/issues/887
[464919d]: https://github.com/driftsys/markspec/commit/464919d
[#886]: https://github.com/driftsys/markspec/issues/886
[c07fc81]: https://github.com/driftsys/markspec/commit/c07fc81
[#884]: https://github.com/driftsys/markspec/issues/884
[f53b7b1]: https://github.com/driftsys/markspec/commit/f53b7b1
[#883]: https://github.com/driftsys/markspec/issues/883
[6964225]: https://github.com/driftsys/markspec/commit/6964225
[#882]: https://github.com/driftsys/markspec/issues/882
[d91f5fe]: https://github.com/driftsys/markspec/commit/d91f5fe
[#881]: https://github.com/driftsys/markspec/issues/881
[28a4fd2]: https://github.com/driftsys/markspec/commit/28a4fd2
[#879]: https://github.com/driftsys/markspec/issues/879
[dbd2f18]: https://github.com/driftsys/markspec/commit/dbd2f18
[#877]: https://github.com/driftsys/markspec/issues/877
[06d9937]: https://github.com/driftsys/markspec/commit/06d9937
[#876]: https://github.com/driftsys/markspec/issues/876
[ac4f781]: https://github.com/driftsys/markspec/commit/ac4f781
[#871]: https://github.com/driftsys/markspec/issues/871
[3bb7d36]: https://github.com/driftsys/markspec/commit/3bb7d36
[#869]: https://github.com/driftsys/markspec/issues/869
[4f3219c]: https://github.com/driftsys/markspec/commit/4f3219c
[#867]: https://github.com/driftsys/markspec/issues/867
[289f841]: https://github.com/driftsys/markspec/commit/289f841
[#864]: https://github.com/driftsys/markspec/issues/864
[9677ae7]: https://github.com/driftsys/markspec/commit/9677ae7
[#858]: https://github.com/driftsys/markspec/issues/858
[b4f8758]: https://github.com/driftsys/markspec/commit/b4f8758
[#846]: https://github.com/driftsys/markspec/issues/846
[f4c3d06]: https://github.com/driftsys/markspec/commit/f4c3d06
[#844]: https://github.com/driftsys/markspec/issues/844
[a968fee]: https://github.com/driftsys/markspec/commit/a968fee
[#849]: https://github.com/driftsys/markspec/issues/849
[adc187a]: https://github.com/driftsys/markspec/commit/adc187a
[#841]: https://github.com/driftsys/markspec/issues/841
[ee5c91e]: https://github.com/driftsys/markspec/commit/ee5c91e
[#829]: https://github.com/driftsys/markspec/issues/829
[375ecf5]: https://github.com/driftsys/markspec/commit/375ecf5
[#828]: https://github.com/driftsys/markspec/issues/828
[2f2ba5a]: https://github.com/driftsys/markspec/commit/2f2ba5a
[dac7d6c]: https://github.com/driftsys/markspec/commit/dac7d6c
[e698de8]: https://github.com/driftsys/markspec/commit/e698de8
[#818]: https://github.com/driftsys/markspec/issues/818
[bc5001d]: https://github.com/driftsys/markspec/commit/bc5001d
[d61d2db]: https://github.com/driftsys/markspec/commit/d61d2db
[c380f0b]: https://github.com/driftsys/markspec/commit/c380f0b
[6ccaef1]: https://github.com/driftsys/markspec/commit/6ccaef1
[d82e7fa]: https://github.com/driftsys/markspec/commit/d82e7fa
[#872]: https://github.com/driftsys/markspec/issues/872
[87f61d6]: https://github.com/driftsys/markspec/commit/87f61d6
[#862]: https://github.com/driftsys/markspec/issues/862
[729c5bf]: https://github.com/driftsys/markspec/commit/729c5bf
[#848]: https://github.com/driftsys/markspec/issues/848
[6d094d1]: https://github.com/driftsys/markspec/commit/6d094d1
[e540dc4]: https://github.com/driftsys/markspec/commit/e540dc4
[655d2da]: https://github.com/driftsys/markspec/commit/655d2da
[44711c6]: https://github.com/driftsys/markspec/commit/44711c6
[#863]: https://github.com/driftsys/markspec/issues/863
[3a0c162]: https://github.com/driftsys/markspec/commit/3a0c162
[#854]: https://github.com/driftsys/markspec/issues/854
[a9c8951]: https://github.com/driftsys/markspec/commit/a9c8951
[#839]: https://github.com/driftsys/markspec/issues/839
[ae39707]: https://github.com/driftsys/markspec/commit/ae39707
[#830]: https://github.com/driftsys/markspec/issues/830
[7ab8391]: https://github.com/driftsys/markspec/commit/7ab8391
[9a80842]: https://github.com/driftsys/markspec/commit/9a80842

## [0.11.0] (2026-07-06)

### Bug Fixes

- **core:** uxil element-bullet diagnostics report paragraph-relative columns
  ([#801]) ([2ea6c29])
- **core:** derive upstream badge label from the resolved git pin ([#802])
  ([ace8d03])
- **core:** federated-upstream polish — remedies, path hygiene, hardening
  ([#799]) ([9dfbbda]), closes 771.

The final batch of the slice-4 follow-up
  issue, plus the accumulated
non-blocking review findings from PRs #797 and
  #798.

Issue items:

- cacheRoot cache-dir construction uses join() in
  upstream_refs.ts and
  cache_check.ts — the template concat mixed the
  platform separator
  with a literal '/', the Windows drift class that bit
  slices 2 and 4.
- MSL-R014 upstream↔upstream collisions get a
  consumer-actionable
  remedy (drop one upstream from project.yaml / coordinate
  an upstream
  rename) instead of "one must rename its entry", which the
  consumer
  cannot perform on two read-only entries. Mixed-tier collisions
  keep
  the rename wording.
- attributeCorpusDiagnostics attributes
  upstream-located findings as
  "from upstream X:" instead of the ADR-030
  "delivered by X:".
- Test hardening: kind:"dependency" fixture in refs_test;
  exact
  MSL-T014 message equality; URI-target-with-upstreams-declared stays
 
  silent; e2e cold-cache soft-fail through compileProject
 
  (UPSTREAM-SNAPSHOT-002 on stderr, show still exits 0).
- **core:** uxil parser emits one specific diagnostic per malformed input
  ([#796]) ([2da9167]), closes 780.
- **core:** uxil element key template becomes a clause after the verb set
  ([#790]) ([364e380])
- **core:** resolve federated upstream slice-3 review follow-ups ([#785])
  ([#791]) ([37c8f01]), closes 785. Addresses the non-blocking findings from the
  /review of #784
(the git dependency fetcher, slice 3 of epic #741).

Important
  — cross-kind id collision: a dependencies: entry deriving an id
already
  claimed by a references: entry is now skipped with an MSL-L216
warning
  (warn-and-write) instead of silently clobbering the
  shared
.markspec/cache/upstreams/<id> namespace. Declared reference ids flow
  into
resolveProjectDependencies via a reservedIds set.

lock exit code:
  markspec lock now exits 2 (still writing the lockfile) when
an upstream
  acquisition warning fires (MSL-L213/L214/L216), per the clig.dev
"2 for
  warnings only" convention, so a bare lock in CI surfaces a dropped or
stale
  pin. Benign resolution advisories (MSL-L102) deliberately do not gate
the exit
  code. lock --format json now surfaces the reference + dependency
warnings, not
  just the resolved-set diagnostics.
- **book:** fail book build on colliding chapter slugs (MSL-K001) ([#788])
  ([4594ac9]), closes 778.
- **lsp:** guard pathToUri against upstream entries with relative locations
  ([#787]) ([0c4c5ca]), closes 783.

Federated-upstream entries carry a
  tree-relative location.file, which
pathToUri (@std/path toFileUrl) cannot
  convert -- it throws
- **book:** rewrite cross-chapter links to their book-build output slugs
  ([#776]) ([536ebb3]), closes 773.

markspec book build's renderer ran plain
  remark-rehype with no
awareness that chapters get renamed (.md -> <slug>.html)
  and flattened
into one output directory. Two consequences:

- A link like
  [Entry format](entry-format.md) kept its .md extension
  in the rendered
  output, 404ing against the real entry-format.html.
- A nested chapter's
  relative link (e.g. ../profiles.md from
  recipes/deploy.md) resolved against
  the flattened output layout
  instead of the original source tree, landing
  outside the book
  entirely.

buildBook() now computes a chapterSlugs map
  (source path -> output
slug) via the newly-shared slugForChapterPath
  (previously duplicated
as a private _slugFor in cli/commands/book.ts) and
  passes it to
renderChapterHtml. A remark plugin resolves each link's href
  against
its own chapter's source directory (not the flattened output
  layout)
and rewrites it to the target chapter's slug when one matches,
  preserving any #fragment. Links to paths outside the book are left
untouched.

### Features

- **mcp:** consolidate Claude client to `--claude`, drop claude-desktop ([#794])
  ([8d6b214]), closes 637.

`markspec mcp install` and `markspec init` now
  expose a single `claude`
client (= Claude Code) instead of `claude-code`, and
  the `claude-desktop`
target is removed. Claude Desktop's
  `claude_desktop_config.json` is the
desktop app's private state file; per the
  sanctioned-surfaces policy
markspec no longer writes it (configure it by hand
  — see
docs/guide/ai-agents.md).

Internal symbol/file names
  (`claudeCodeDescriptor`, `mcp_adapters_claude_code.ts`) keep their
  product-accurate names; only the
CLI-facing id string changes. E2e coverage of
  the shared managed-block flow
(force-write + no-op, sibling/JSONC
  preservation, --remove, non-TTY safety)
is retargeted from claude-desktop to
  claude, not dropped.
- federated upstream slice 3 — git dependency fetcher ([#743]) ([#784])
  ([86abb32])
- **lsp:** federated upstream slice 5 — LSP + MCP surfaces ([#782])
  ([99eaa93])
- **core:** uxil parser — ux: reference grammar + declaration forms ([#725])
  ([#779]) ([618ecf9])
- **core:** typl table declaration surface ([#724]) ([#772]) ([12f92f3]), closes
  724.

### Documentation

- **docs:** fix uxil docs review findings ([438ebba])
- **docs:** garden S12 uxil docs working memory to archive ([735d17c])
- **docs:** add ADR-034 to architecture indexes, fix stale typl surface count
  ([ff55b47])
- **docs:** fix UXIL-022 description in uxil guide chapter ([08c2ef2])
- **docs:** add uxil guide chapter ([1de1f72])
- **docs:** expand uxil language reference chapter ([a0e3bef])
- **docs:** fold typl namespacing + table surface into ADR-019 ([9b76658])
- **docs:** add ADR-034 uxil interaction DSL ([0e06536])
- **docs:** S12 uxil docs implementation plan ([b3d9f43])
- **docs:** S12 uxil docs design spec ([24d6e3b])
- **docs:** surface typl and AST chapters on the docs landing page ([1a94353])
- **docs:** fix review findings from 8-angle audit of [#746]'s garden PR
  ([#795]) ([3afcf93])
- **docs:** federated upstream slice 6 — ADR-031, spec/guide, garden ([#746])
  ([#792]) ([fd513fb]), closes 746.
- **docs:** fix editor-vscode.md diagnostics-gating troubleshooting text
  ([#775]) ([76f1d72]), closes 774.

The prior text implied a file needs entry
  markers or trace attributes
nearby to get diagnostics. That conflated
  isMarkspecFile (the actual, extension-only diagnostics gate) with
  isDocCommentContext (a separate, position-level guard used only by
  hover/completion/definition/rename in
source files, never by diagnostics or
  .md files).
- **docs:** ADR-032 — process metadata and profile activation are orthogonal
  ([#777]) ([998f83b]), closes 747.

Records the design decision that the org
  SSOT `process:` field and
`.markspec.yaml` `profiles:` activation stay
  decoupled: markspec neither
resolves nor validates one against the other.
  Detecting a divergence would
require a canonical process-framework →
  profile-package map that does not
exist and would drag process vocabulary into
  core, against the ADR-009/010
boundary. Names the deferred profile-manifest
  bridge (a `realizes-process:`
declaration consumed by an org dashboard, never
  by core) as the future seam
if reconciliation is ever wanted.

Settles open
  question §9 #2 of the federated-upstream resolution design, which scoped this
  out. Index integration (overview.md reading order, AGENTS.md ADR list) is
  deferred to batch with ADR-031 (federated-upstream
slice 6, #746) to avoid a
  numbering gap.

### Refactoring

- **core:** partition upstream-exempt entries once in the validator ([#798])
  ([210b63e])
- **core:** consolidate lockfile→upstream hydration into core/upstream
  ([#797]) ([d0ed4b1])

### BREAKING CHANGES

- `--client claude-code` becomes `--client claude`; `--client
claude-desktop` is removed (configure Claude Desktop manually). Pre-1.0.

[0.11.0]: https://github.com/driftsys/markspec/compare/v2.0.0...v0.11.0
[2ea6c29]: https://github.com/driftsys/markspec/commit/2ea6c29
[#801]: https://github.com/driftsys/markspec/issues/801
[ace8d03]: https://github.com/driftsys/markspec/commit/ace8d03
[#802]: https://github.com/driftsys/markspec/issues/802
[9dfbbda]: https://github.com/driftsys/markspec/commit/9dfbbda
[#799]: https://github.com/driftsys/markspec/issues/799
[2da9167]: https://github.com/driftsys/markspec/commit/2da9167
[#796]: https://github.com/driftsys/markspec/issues/796
[364e380]: https://github.com/driftsys/markspec/commit/364e380
[#790]: https://github.com/driftsys/markspec/issues/790
[37c8f01]: https://github.com/driftsys/markspec/commit/37c8f01
[#785]: https://github.com/driftsys/markspec/issues/785
[#791]: https://github.com/driftsys/markspec/issues/791
[4594ac9]: https://github.com/driftsys/markspec/commit/4594ac9
[#788]: https://github.com/driftsys/markspec/issues/788
[0c4c5ca]: https://github.com/driftsys/markspec/commit/0c4c5ca
[#787]: https://github.com/driftsys/markspec/issues/787
[536ebb3]: https://github.com/driftsys/markspec/commit/536ebb3
[#776]: https://github.com/driftsys/markspec/issues/776
[8d6b214]: https://github.com/driftsys/markspec/commit/8d6b214
[#794]: https://github.com/driftsys/markspec/issues/794
[86abb32]: https://github.com/driftsys/markspec/commit/86abb32
[#743]: https://github.com/driftsys/markspec/issues/743
[#784]: https://github.com/driftsys/markspec/issues/784
[99eaa93]: https://github.com/driftsys/markspec/commit/99eaa93
[#782]: https://github.com/driftsys/markspec/issues/782
[618ecf9]: https://github.com/driftsys/markspec/commit/618ecf9
[#725]: https://github.com/driftsys/markspec/issues/725
[#779]: https://github.com/driftsys/markspec/issues/779
[12f92f3]: https://github.com/driftsys/markspec/commit/12f92f3
[#724]: https://github.com/driftsys/markspec/issues/724
[#772]: https://github.com/driftsys/markspec/issues/772
[438ebba]: https://github.com/driftsys/markspec/commit/438ebba
[735d17c]: https://github.com/driftsys/markspec/commit/735d17c
[ff55b47]: https://github.com/driftsys/markspec/commit/ff55b47
[08c2ef2]: https://github.com/driftsys/markspec/commit/08c2ef2
[1de1f72]: https://github.com/driftsys/markspec/commit/1de1f72
[a0e3bef]: https://github.com/driftsys/markspec/commit/a0e3bef
[9b76658]: https://github.com/driftsys/markspec/commit/9b76658
[0e06536]: https://github.com/driftsys/markspec/commit/0e06536
[b3d9f43]: https://github.com/driftsys/markspec/commit/b3d9f43
[24d6e3b]: https://github.com/driftsys/markspec/commit/24d6e3b
[1a94353]: https://github.com/driftsys/markspec/commit/1a94353
[3afcf93]: https://github.com/driftsys/markspec/commit/3afcf93
[#746]: https://github.com/driftsys/markspec/issues/746
[#795]: https://github.com/driftsys/markspec/issues/795
[fd513fb]: https://github.com/driftsys/markspec/commit/fd513fb
[#792]: https://github.com/driftsys/markspec/issues/792
[76f1d72]: https://github.com/driftsys/markspec/commit/76f1d72
[#775]: https://github.com/driftsys/markspec/issues/775
[998f83b]: https://github.com/driftsys/markspec/commit/998f83b
[#777]: https://github.com/driftsys/markspec/issues/777
[210b63e]: https://github.com/driftsys/markspec/commit/210b63e
[#798]: https://github.com/driftsys/markspec/issues/798
[d0ed4b1]: https://github.com/driftsys/markspec/commit/d0ed4b1
[#797]: https://github.com/driftsys/markspec/issues/797

## [0.10.3] (2026-07-03)

### Features

- **core:** table declaration surface via msTableCaption ([#738]) ([a72b6cf]),
  closes 721.
- **core:** entry-local base-resolution engine for declaration surfaces
  ([80bd338]), closes 722.

### Bug Fixes

- **core:** parse directive comments consistently before the trailer ([#687])
  ([e721e0e]), closes 687.

### Refactoring

- **core:** extract shared declaration-surface machinery (typl surfaces →
  core/decl) ([#736]) ([3e5d27c]), closes 720.

[0.10.3]: https://github.com/driftsys/markspec/compare/v0.10.2...v0.10.3
[a72b6cf]: https://github.com/driftsys/markspec/commit/a72b6cf
[#738]: https://github.com/driftsys/markspec/issues/738
[80bd338]: https://github.com/driftsys/markspec/commit/80bd338
[e721e0e]: https://github.com/driftsys/markspec/commit/e721e0e
[#687]: https://github.com/driftsys/markspec/issues/687
[3e5d27c]: https://github.com/driftsys/markspec/commit/3e5d27c
[#736]: https://github.com/driftsys/markspec/issues/736

## [0.10.2] (2026-07-03)

### Bug Fixes

- **cli:** refuse to overwrite read-only profile-delivered documents ([#700])
  ([2933276])
- **core:** reject symlink-escaping profile-delivered documents ([#699])
  ([aeddcdd])
- **mcp:** resolve a relative project-root candidate before the walk ([#701])
  ([9bb3052])
- **core:** make the MSL-F011 gate corpus-blind like fmt ([#698]) ([3969213])
- **core:** still flag spaced-key trailer typos as MSL-P022 ([#697]) ([76f693d])
- **cli:** watchdog install commands against a stalled config read ([#634])
  ([16f9e89])
- **mcp:** fall back to .markspec.yaml directory when no project.yaml exists
  ([50cc28e]), closes 647.

A .markspec.yaml-only activation (valid per ADR-008)
  previously left
projectRoot undefined even though markspecDetected was true,
  so the
soft gate never fired and getCompiled/forceRefresh threw an
  internal
"no project.yaml found" error instead of working. createProject
  now
falls back to discoverMarkspecRoot's directory when
  discoverProjectRoot
finds nothing, so compile-backed tools work for these
  projects too.
- **core:** detect and collapse soft-wrapped entry titles ([#686]) ([31f1ed3]),
  closes 686.
- **lsp:** fence-aware rename/highlights, MSL-R014 for corpus collisions
  ([#685]) ([8426917]), closes 680.
Addresses the LSP MSL-R014 item in #674's
  Polish section (other items in
that bundle remain open).
- **core:** compute prose-lint scope with profile and corpus-awareness
  ([3a4cff5])

### Features

- **cli:** surface lockfile edge-drift in doctor ([#658]) ([be65e3b]), closes
  658.

### Refactoring

- **core:** single shared project-entry collector ([#684]) ([17a8a90]), closes
  684.
- **core:** delivered-documents follow-up — formatEntryOrigin, corpus-load
  DRY, tests, polish ([36eec94]), closes 674.
- **core:** lift check gate blocks into pure core/gates stages ([3208e9f]),
  closes 659.

[0.10.2]: https://github.com/driftsys/markspec/compare/v0.10.1...v0.10.2
[2933276]: https://github.com/driftsys/markspec/commit/2933276
[#700]: https://github.com/driftsys/markspec/issues/700
[aeddcdd]: https://github.com/driftsys/markspec/commit/aeddcdd
[#699]: https://github.com/driftsys/markspec/issues/699
[9bb3052]: https://github.com/driftsys/markspec/commit/9bb3052
[#701]: https://github.com/driftsys/markspec/issues/701
[3969213]: https://github.com/driftsys/markspec/commit/3969213
[#698]: https://github.com/driftsys/markspec/issues/698
[76f693d]: https://github.com/driftsys/markspec/commit/76f693d
[#697]: https://github.com/driftsys/markspec/issues/697
[16f9e89]: https://github.com/driftsys/markspec/commit/16f9e89
[#634]: https://github.com/driftsys/markspec/issues/634
[50cc28e]: https://github.com/driftsys/markspec/commit/50cc28e
[31f1ed3]: https://github.com/driftsys/markspec/commit/31f1ed3
[#686]: https://github.com/driftsys/markspec/issues/686
[8426917]: https://github.com/driftsys/markspec/commit/8426917
[#685]: https://github.com/driftsys/markspec/issues/685
[3a4cff5]: https://github.com/driftsys/markspec/commit/3a4cff5
[be65e3b]: https://github.com/driftsys/markspec/commit/be65e3b
[#658]: https://github.com/driftsys/markspec/issues/658
[17a8a90]: https://github.com/driftsys/markspec/commit/17a8a90
[#684]: https://github.com/driftsys/markspec/issues/684
[36eec94]: https://github.com/driftsys/markspec/commit/36eec94
[3208e9f]: https://github.com/driftsys/markspec/commit/3208e9f

## [0.10.1] (2026-07-02)

### Features

- **lsp:** seed delivered corpus at first index; guard rename; badge completions
  ([c6598b1])
- **mcp:** delivered-document resources + corpus in compiled context ([a8a2fdd])
- **core:** origin column in reports and serialized export ([573eba2])
- **cli:** surface delivered documents in show, profile show, doctor ([e00c05d])
- **cli:** inject delivered corpus into check/compile with attributed locations
  ([04aec20])
- **core:** corpus injection in compile + MSL-R014 collision + attribution
  ([ba90823])
- **core:** loadDeliveredCorpus + Entry.origin provenance ([2259435])
- **core:** resolve delivered documents on the effective profile ([6395a87])
- **core:** parse profile.delivers manifest section (ADR-029) ([4bb2a4a])
- **lsp:** whole-document markdown formatting in documentFormatting (ADR-029)
  ([b4502db])
- **cli:** whole-document markdown formatting in fmt and check (ADR-029, closes
  [#649]) ([71a9585])
- **core:** polish entry bodies via the markdown pass in emitBodyViaAst
  (ADR-029) ([a6b5cd8])
- **core:** route prose segments through the markdown pass in format() (ADR-029)
  ([48af70b])
- **core:** add gated prose-segment formatting pass (ADR-029) ([ad9c01f])
- **core:** add CommonMark-semantic markdown equivalence gate (ADR-029)
  ([60147cc])
- **core:** add embedded dprint-markdown formatter loader (ADR-029) ([37f9ba0])

### Bug Fixes

- **cli:** strip trailing whitespace in init --help snapshot ([634a2ad])
- **core:** keep fence tracking in sync across trailer continuations (review)
  ([059896e])
- **core:** skip fenced code regions in ref canonicalisation ([#668])
  ([96ae98a])
- **lsp:** guard formatting and rename edits against corpus files ([5c45c43])
- **cli:** keep prose lint and --strict corpus-blind in check ([e90992f])
- **core:** flag corpus-to-corpus inter-tier ID collisions as MSL-R014
  ([6f9f839])
- **cli:** add origin column to CSV export; correct ADR-029/guide accuracy
  ([c09c3a4])
- **lsp:** guard document sync against corpus files and isolate corpus seed
  failures ([7d97348])
- **mcp:** surface corpus-load diagnostics in compiled context ([7caf093])
- **cli:** surface corpus-load issues in profile show delivers block ([d78ff78])
- **cli:** keep lock gate corpus-blind and render corpus paths in show
  ([efb0794])
- **core:** harden dprint loader (freeze configs, clean load error, LSP fallback
  visibility) ([#669]) ([0500749])
- **docs:** serve /schemas/ landing page and fix project.yaml $schema URL
  ([1b7693e])
- **core:** distinguish prose-pass throw vs non-equivalent in MSL-F012
  (self-review) ([f460a34])
- **core:** harden and scope the ADR-029 markdown pass (review follow-ups)
  ([31ab80b])
- **core:** renumber markdown-pass fallback advisory to MSL-F012 (F011 taken by
  ref-canon drift) ([50a65cc])
- **core:** restrict the markdown pass to markdown files and unpoison the loader
  cache (final review) ([c77370c])
- **core:** budget entry-body polish width for list-item indent (ADR-029
  convergence) ([f28d49f])
- **core:** clamp overlapping or malformed extents in prose pass (reviewer
  finding) ([62d0a4c])
- **core:** scope md_equiv whitespace collapse to ASCII (reviewer finding)
  ([2b243b8])

### Refactoring

- **core:** extract loader-or-exit helper + pure F012 message, degrade LSP
  gracefully (review) ([dc35513])

### Documentation

- **docs:** archive profile-delivered-documents working memory ([115a546])
- **docs:** ADR-029 profile-delivered documents + guide + schema ([5405b39])
- **docs:** add profile-delivered documents spec + plan (working memory)
  ([9f1bd7d])
- **repo:** garden whole-document markdown formatting working memory (ADR-029)
  ([3e17c0f])
- **repo:** ADR-029 whole-document markdown formatting + one-time reformat
  ([7c78d41])
- **repo:** add whole-document markdown formatting spec + implementation plan
  ([40fea8f])

[0.10.1]: https://github.com/driftsys/markspec/compare/v0.9.0...v0.10.1
[c6598b1]: https://github.com/driftsys/markspec/commit/c6598b1
[a8a2fdd]: https://github.com/driftsys/markspec/commit/a8a2fdd
[573eba2]: https://github.com/driftsys/markspec/commit/573eba2
[e00c05d]: https://github.com/driftsys/markspec/commit/e00c05d
[04aec20]: https://github.com/driftsys/markspec/commit/04aec20
[ba90823]: https://github.com/driftsys/markspec/commit/ba90823
[2259435]: https://github.com/driftsys/markspec/commit/2259435
[6395a87]: https://github.com/driftsys/markspec/commit/6395a87
[4bb2a4a]: https://github.com/driftsys/markspec/commit/4bb2a4a
[b4502db]: https://github.com/driftsys/markspec/commit/b4502db
[71a9585]: https://github.com/driftsys/markspec/commit/71a9585
[#649]: https://github.com/driftsys/markspec/issues/649
[a6b5cd8]: https://github.com/driftsys/markspec/commit/a6b5cd8
[48af70b]: https://github.com/driftsys/markspec/commit/48af70b
[ad9c01f]: https://github.com/driftsys/markspec/commit/ad9c01f
[60147cc]: https://github.com/driftsys/markspec/commit/60147cc
[37f9ba0]: https://github.com/driftsys/markspec/commit/37f9ba0
[634a2ad]: https://github.com/driftsys/markspec/commit/634a2ad
[059896e]: https://github.com/driftsys/markspec/commit/059896e
[96ae98a]: https://github.com/driftsys/markspec/commit/96ae98a
[#668]: https://github.com/driftsys/markspec/issues/668
[5c45c43]: https://github.com/driftsys/markspec/commit/5c45c43
[e90992f]: https://github.com/driftsys/markspec/commit/e90992f
[6f9f839]: https://github.com/driftsys/markspec/commit/6f9f839
[c09c3a4]: https://github.com/driftsys/markspec/commit/c09c3a4
[7d97348]: https://github.com/driftsys/markspec/commit/7d97348
[7caf093]: https://github.com/driftsys/markspec/commit/7caf093
[d78ff78]: https://github.com/driftsys/markspec/commit/d78ff78
[efb0794]: https://github.com/driftsys/markspec/commit/efb0794
[0500749]: https://github.com/driftsys/markspec/commit/0500749
[#669]: https://github.com/driftsys/markspec/issues/669
[1b7693e]: https://github.com/driftsys/markspec/commit/1b7693e
[f460a34]: https://github.com/driftsys/markspec/commit/f460a34
[31ab80b]: https://github.com/driftsys/markspec/commit/31ab80b
[50a65cc]: https://github.com/driftsys/markspec/commit/50a65cc
[c77370c]: https://github.com/driftsys/markspec/commit/c77370c
[f28d49f]: https://github.com/driftsys/markspec/commit/f28d49f
[62d0a4c]: https://github.com/driftsys/markspec/commit/62d0a4c
[2b243b8]: https://github.com/driftsys/markspec/commit/2b243b8
[dc35513]: https://github.com/driftsys/markspec/commit/dc35513
[115a546]: https://github.com/driftsys/markspec/commit/115a546
[5405b39]: https://github.com/driftsys/markspec/commit/5405b39
[9f1bd7d]: https://github.com/driftsys/markspec/commit/9f1bd7d
[3e17c0f]: https://github.com/driftsys/markspec/commit/3e17c0f
[7c78d41]: https://github.com/driftsys/markspec/commit/7c78d41
[40fea8f]: https://github.com/driftsys/markspec/commit/40fea8f

## [0.9.0] (2026-07-02)

### Refactoring

- **repo:** unify LSP and lock walkers on core/discovery ([131f9a9])

### Features

- **cli:** detect reference-canonicalization drift in check (MSL-F011)
  ([aa3f89a]), closes 660.
- **cli:** add GitHub Copilot MCP install client ([83781a8]), closes 635.
- **release:** add aarch64-unknown-linux-gnu target ([23fe5a2]), closes [#632]
- **cli:** advisory prose-lint gate in markspec check ([40e5666])
- **cli:** offline lockfile gate (parse + MSL-L212 edge drift) in check
  ([954e1f5])
- **cli:** MSL-F010 fmt-drift gate in markspec check ([5c8415b])
- **cli:** bare markspec check validates the whole project ([0670ba5])
- **cli:** markspec lint paths optional, defaults to whole project ([5d977df])
- **cli:** markspec fmt defaults to whole-project markdown scope ([f74946e])
- **cli:** resolveScope shared project-wide default scope resolution ([9109929])
- **core:** exclude patterns in project.yaml for file discovery ([28c8e00])
- **core:** gitignore-aware project file discovery walker ([a8416ac])
- **core:** gitignore pattern matcher for project discovery ([0cdcb93])

### Bug Fixes

- **cli:** correct the bare-invocation "no project root" message ([433e3e6]),
  closes 666.
- **core:** restore built-in skip for common build-output dirs ([8b578de]),
  closes 661.
- **cli:** sharpen MSL-L212 message for the lock source-file widening
  ([113b76b]), closes 663.
- **core:** flag only recognized trailer keys as misplaced trailers (P020)
  ([3b0d848]), closes 654.
- **core:** stop misparsing colons in body content as trailer attributes
  ([85fc7c3]), closes 648.
- **mcp:** resolve project root via env-var + cwd discovery ([#641]) ([#650])
  ([c419b02])
- **repo:** make install.sh POSIX-clean so `curl … | sh` works ([#639])
  ([2cd4a91])
- **cli:** attach markspec.lock location to MSL-L212 ([ee9b780])
- **core:** complete gitignore baseDir regex escape (* ? [ ]) ([1b61e73])
- **cli:** fmt honors project.yaml exclude when building ref index ([59a49c7])
- **cli:** scope MSL-F010 fmt-drift gate to project-wide check only ([7b92d32])
- **core:** collapse consecutive gitignore stars, skip invalid patterns
  ([1f80761])
- **cli:** bare markspec prints help instead of exiting silently ([3d74120])
- **core:** listing filename trigger only fires for markdown files ([4d9089e])

### Documentation

- **repo:** garden CLI smoother-defaults into ADR-027, archive working memory
  ([63786fc])
- **repo:** clarify project.yaml exclude applies to bare invocation only
  ([c865e38])
- **repo:** document project-scope defaults and composite check gate ([76a34a9])
- **repo:** add CLI smoother-defaults spec and implementation plan ([27a516e])

[0.9.0]: https://github.com/driftsys/markspec/compare/v0.8.0...v0.9.0
[131f9a9]: https://github.com/driftsys/markspec/commit/131f9a9
[aa3f89a]: https://github.com/driftsys/markspec/commit/aa3f89a
[83781a8]: https://github.com/driftsys/markspec/commit/83781a8
[23fe5a2]: https://github.com/driftsys/markspec/commit/23fe5a2
[#632]: https://github.com/driftsys/markspec/issues/632
[40e5666]: https://github.com/driftsys/markspec/commit/40e5666
[954e1f5]: https://github.com/driftsys/markspec/commit/954e1f5
[5c8415b]: https://github.com/driftsys/markspec/commit/5c8415b
[0670ba5]: https://github.com/driftsys/markspec/commit/0670ba5
[5d977df]: https://github.com/driftsys/markspec/commit/5d977df
[f74946e]: https://github.com/driftsys/markspec/commit/f74946e
[9109929]: https://github.com/driftsys/markspec/commit/9109929
[28c8e00]: https://github.com/driftsys/markspec/commit/28c8e00
[a8416ac]: https://github.com/driftsys/markspec/commit/a8416ac
[0cdcb93]: https://github.com/driftsys/markspec/commit/0cdcb93
[433e3e6]: https://github.com/driftsys/markspec/commit/433e3e6
[8b578de]: https://github.com/driftsys/markspec/commit/8b578de
[113b76b]: https://github.com/driftsys/markspec/commit/113b76b
[3b0d848]: https://github.com/driftsys/markspec/commit/3b0d848
[85fc7c3]: https://github.com/driftsys/markspec/commit/85fc7c3
[c419b02]: https://github.com/driftsys/markspec/commit/c419b02
[#641]: https://github.com/driftsys/markspec/issues/641
[#650]: https://github.com/driftsys/markspec/issues/650
[2cd4a91]: https://github.com/driftsys/markspec/commit/2cd4a91
[#639]: https://github.com/driftsys/markspec/issues/639
[ee9b780]: https://github.com/driftsys/markspec/commit/ee9b780
[1b61e73]: https://github.com/driftsys/markspec/commit/1b61e73
[59a49c7]: https://github.com/driftsys/markspec/commit/59a49c7
[7b92d32]: https://github.com/driftsys/markspec/commit/7b92d32
[1f80761]: https://github.com/driftsys/markspec/commit/1f80761
[3d74120]: https://github.com/driftsys/markspec/commit/3d74120
[4d9089e]: https://github.com/driftsys/markspec/commit/4d9089e
[63786fc]: https://github.com/driftsys/markspec/commit/63786fc
[c865e38]: https://github.com/driftsys/markspec/commit/c865e38
[76a34a9]: https://github.com/driftsys/markspec/commit/76a34a9
[27a516e]: https://github.com/driftsys/markspec/commit/27a516e

## [0.8.0] (2026-06-08)

### Bug Fixes

- **core:** refuse self-upgrade for cargo-managed installs ([f1fd493])
- **core:** suggest the declared spelling on a case-only enum mismatch
  ([48e9215])
- **core:** canonicalise/heal \-continued multi-line trace values in fmt
  ([ea601b7]), refs 593. Closes #606.
- **cli:** report only succeeded MCP clients and gate the binary-path warning
  ([a349632])
- **cli:** warn when init writes a stub markspec.lock for non-default profiles
  ([5298c57])

### Refactoring

- **repo:** split profile-authoring skills into a separate bundle ([53317c3])
- **cli:** de-brittle init's non-TTY profile handling ([97828dc])

### Documentation

- **repo:** guide agents to discover the active (child) profile via MCP
  ([ae750ec])

### BREAKING CHANGES

- installing markspec-core no longer ships
markspec-profile-bundle-authoring or markspec-scaffold-profile-bundle.
Profile authors install markspec-profile-authoring instead. Pre-1.0,
no migration shim.

[0.8.0]: https://github.com/driftsys/markspec/compare/v0.7.4...v0.8.0
[f1fd493]: https://github.com/driftsys/markspec/commit/f1fd493
[48e9215]: https://github.com/driftsys/markspec/commit/48e9215
[ea601b7]: https://github.com/driftsys/markspec/commit/ea601b7
[a349632]: https://github.com/driftsys/markspec/commit/a349632
[5298c57]: https://github.com/driftsys/markspec/commit/5298c57
[53317c3]: https://github.com/driftsys/markspec/commit/53317c3
[97828dc]: https://github.com/driftsys/markspec/commit/97828dc
[ae750ec]: https://github.com/driftsys/markspec/commit/ae750ec

## [0.7.4] (2026-06-06)

### Documentation

- **docs:** rewrite VS Code extension marketplace overview ([6f7b2ce])

[0.7.4]: https://github.com/driftsys/markspec/compare/v0.7.3...v0.7.4
[6f7b2ce]: https://github.com/driftsys/markspec/commit/6f7b2ce

## [0.7.3] (2026-06-06)

### Features

- **cli:** named-aware authoring + validate-pattern-at-load ([#597], [#598])
  ([be4a8a9])
- **cli:** fmt canonicalises + heals trace references (project-aware) ([#604])
  ([a2a2f82])
- **core:** persist a per-edge ULID identity ledger in markspec lock ([#602])
  ([0125244])
- **core:** resolve trace targets by display ID or ULID; warn MSL-L006 on miss
  ([622ba78])
- **core:** accept display-ID-shaped tokens in id/id-list value gate ([7eefec0])
- **core:** classify named types via counter-less display-id-pattern
  ([b792c53]), closes 594.

### Bug Fixes

- **core:** make compareLockEdges a total order ([d4ecc67]), closes 611.
- **core:** make compareLockEdges a total order by appending targetUlid
  tiebreaker ([c361ede])
- **core:** suppress MSL-L006 under file-local check via projectWide flag
  ([6ba1c39])
- **lsp:** gate activation and event log on .markspec.yaml ([#609]) ([cafbcc5])
- **core:** guard entry classification against a malformed display-id-pattern
  ([8237e98])
- **core:** handle CRLF line endings in trace-ref canonicalisation ([510ddb0])
- **core:** unify the two display-id-pattern parsers ([5e00662]), closes 596.
- **lsp:** self-ignore the .markspec event-log directory ([7a9b9ee])

### Documentation

- **repo:** fold tension framing, end-state diagram, generated-cache alternative
  into ADR-026 ([2a31912])
- **repo:** add ADR-026 display-ID trace resolution ([ccef21a]), refs 593.
- **spec:** document display-ID trace values + MSL-L006 ([f50c22d])

[0.7.3]: https://github.com/driftsys/markspec/compare/v0.7.2...v0.7.3
[be4a8a9]: https://github.com/driftsys/markspec/commit/be4a8a9
[#597]: https://github.com/driftsys/markspec/issues/597
[#598]: https://github.com/driftsys/markspec/issues/598
[a2a2f82]: https://github.com/driftsys/markspec/commit/a2a2f82
[#604]: https://github.com/driftsys/markspec/issues/604
[0125244]: https://github.com/driftsys/markspec/commit/0125244
[#602]: https://github.com/driftsys/markspec/issues/602
[622ba78]: https://github.com/driftsys/markspec/commit/622ba78
[7eefec0]: https://github.com/driftsys/markspec/commit/7eefec0
[b792c53]: https://github.com/driftsys/markspec/commit/b792c53
[d4ecc67]: https://github.com/driftsys/markspec/commit/d4ecc67
[c361ede]: https://github.com/driftsys/markspec/commit/c361ede
[6ba1c39]: https://github.com/driftsys/markspec/commit/6ba1c39
[cafbcc5]: https://github.com/driftsys/markspec/commit/cafbcc5
[#609]: https://github.com/driftsys/markspec/issues/609
[8237e98]: https://github.com/driftsys/markspec/commit/8237e98
[510ddb0]: https://github.com/driftsys/markspec/commit/510ddb0
[5e00662]: https://github.com/driftsys/markspec/commit/5e00662
[7a9b9ee]: https://github.com/driftsys/markspec/commit/7a9b9ee
[2a31912]: https://github.com/driftsys/markspec/commit/2a31912
[ccef21a]: https://github.com/driftsys/markspec/commit/ccef21a
[f50c22d]: https://github.com/driftsys/markspec/commit/f50c22d

## [0.7.2] (2026-06-03)

### Bug Fixes

- **repo:** default vscode server.path to bundled binary ([#588]) ([3a496b4])

[0.7.2]: https://github.com/driftsys/markspec/compare/v0.7.1...v0.7.2
[3a496b4]: https://github.com/driftsys/markspec/commit/3a496b4
[#588]: https://github.com/driftsys/markspec/issues/588

## [0.7.1] (2026-06-01)

### Bug Fixes

- **cli:** pin self-upgrade release origin to github.com ([#580]) ([097266e]),
  closes 580.

[0.7.1]: https://github.com/driftsys/markspec/compare/v0.7.0...v0.7.1
[097266e]: https://github.com/driftsys/markspec/commit/097266e
[#580]: https://github.com/driftsys/markspec/issues/580

## [0.7.0] (2026-05-30)

### Documentation

- **repo:** remind agents to verify tree-sitter grammars in fresh worktrees
  ([caba43c])
- **repo:** apply dprint formatting to ADR-024 ([1cc66ed])
- **repo:** add ADR-024 interface-as-contract ([a21d01b])
- **docs:** rewrite install guide for marketplace and three onboarding paths
  ([6f73d50])
- **spec:** add agent-first authoring CUJs (pure prompt + batch) ([6fde8ee])
- **spec:** add authoring-experience design (completion, highlighting,
  lifecycle) ([815dba0])
- **docs:** refresh entry-rendering and typl-bindings examples ([9285306])

### Features

- **repo:** add 'Install CLI to PATH' command to vscode extension ([3ee006d])
- **cli:** report toolchain floor skew in markspec doctor ([41c6b84])
- **core:** model interfaces as contracts, not components ([#569]) ([3cdde94])
- **mcp:** add entry_show, entry_list, entry_neighborhood read tools ([5aefcf5])
- publish config JSON schemas (profile, .markspec.yaml, lock) on Pages ([#566])
  ([b8bdccb])

### Bug Fixes

- **repo:** use fromFileUrl for grammars dir (Windows path) ([2176de3])

### Refactoring

- **core:** single-source trace-relation & type-family metadata ([bf08748])
- **cli:** rename format→fmt, validate→check; remove hook ([#570])
  ([c51ce28])

[0.7.0]: https://github.com/driftsys/markspec/compare/v0.6.2...v0.7.0
[caba43c]: https://github.com/driftsys/markspec/commit/caba43c
[1cc66ed]: https://github.com/driftsys/markspec/commit/1cc66ed
[a21d01b]: https://github.com/driftsys/markspec/commit/a21d01b
[6f73d50]: https://github.com/driftsys/markspec/commit/6f73d50
[6fde8ee]: https://github.com/driftsys/markspec/commit/6fde8ee
[815dba0]: https://github.com/driftsys/markspec/commit/815dba0
[9285306]: https://github.com/driftsys/markspec/commit/9285306
[3ee006d]: https://github.com/driftsys/markspec/commit/3ee006d
[41c6b84]: https://github.com/driftsys/markspec/commit/41c6b84
[3cdde94]: https://github.com/driftsys/markspec/commit/3cdde94
[#569]: https://github.com/driftsys/markspec/issues/569
[5aefcf5]: https://github.com/driftsys/markspec/commit/5aefcf5
[b8bdccb]: https://github.com/driftsys/markspec/commit/b8bdccb
[#566]: https://github.com/driftsys/markspec/issues/566
[2176de3]: https://github.com/driftsys/markspec/commit/2176de3
[bf08748]: https://github.com/driftsys/markspec/commit/bf08748
[c51ce28]: https://github.com/driftsys/markspec/commit/c51ce28
[#570]: https://github.com/driftsys/markspec/issues/570

## [0.6.2] (2026-05-29)

### Bug Fixes

- **cli:** use 127.0.0.1 in self-upgrade test client URLs for Windows
  ([b8646af])
- **cli:** address final-review feedback on self-upgrade ([7b98a6d])
- **lsp:** prevent duplicate display IDs across rapid scaffold accepts
  ([7e884b8])
- **cli:** treat Prompter EOF as abort, not bundled-default confirmation
  ([eb8de6a])
- **cli:** recognise Windows cmd.exe 9009 as upskill-not-found ([be36505])
- **lsp:** register openDefinition and openReferences in VS Code extension
  ([724c5ad]), closes 547.
- **lsp:** share display-id-pattern parsing between CLI and LSP ([3e980c1])
- **cli:** guard MCP executor branch on action kind ([46143ae])
- **cli:** walk parent dirs in MemFs.mkdir before adding leaf ([1dd0a5a])
- **lsp:** pre-init event queue + vscode logPath rewire + missing tally
  ([db6a30e])
- **cli:** gate test-only env detect-hook behind MARKSPEC_TEST_MODE ([937f8fc])
- **cli:** only record init actions that actually executed ([4cc3a1c])
- **cli:** return undefined when which/where stdout is empty ([c75b5e1])
- **cli:** normalize Windows backslashes in MemFs path keys ([aa90370])
- **cli:** use join() for cross-platform path fixtures in MCP adapter tests
  ([3bfd402])
- **cli:** pad batch-mode synthetic IDs to 4 digits; tighten docs ([7a07407])
- **cli:** lock in score-command edge cases (no-input help; --text precedence)
  ([10add4a])
- **cli:** honest --format help text and error-path test for score ([76a9c27])
- **mcp:** use join() for cross-platform path fixtures in project_test
  ([1534d66])

### Documentation

- **docs:** align profile docs with current declaration + npm distribution
  ([dc40333])
- **docs:** lead landing page with the User Guide ([753bb72])
- **lsp:** refresh _getLockfile comment to note buildVersionNotification
  consumer ([00d26f5])
- **cli:** mark runProfilePicker as unwired with TODO([#544]) ([40bdca0]),
  closes 544.
- **core:** note severity-partition assumption in ScoreTextResult ([a1b1bba])
- **docs:** add ADR-023 for MCP trigger language and soft gate ([72bae95])
- **docs:** align cheatsheet with spec model and add typl bindings ([626cfd5])

### Features

- **cli:** add markspec self-upgrade command ([2c5fc5c])
- **cli:** add self-upgrade HTTP helpers (tag, tarball, checksum, sha256)
  ([b0cb50b])
- **cli:** add self-upgrade rename-dance swap + writability probe ([29a584d])
- **cli:** add self-upgrade single-binary tarball extractor ([efb34d9])
- **core:** re-export self-upgrade helpers from core/mod ([c8ef013])
- **core:** add self-upgrade package-manager path classifier ([54a2a68])
- **core:** add self-upgrade release URL builder + sha256 line parser
  ([f697b45])
- **core:** add self-upgrade version comparison (compareVersions) ([3c545ef])
- **core:** add self-upgrade target detection (detectTarget, platformFromBuild)
  ([2ff1afb])
- **lsp:** mid-typed display-ID auto-complete in block scaffold ([71ef2a3])
- **lsp:** server-side prefix filter on trace-attribute completion ([097be05])
- **lsp:** narrow trace-attribute completions by profile target type ([a8a56d0])
- **lsp:** wire markspec/version notification into vscode status bar ([511d163])
- **lsp:** include toolchain floor + skew verdict in markspec/version
  ([f1698e2])
- **lsp:** add buildVersionNotification helper for markspec/version payload
  ([f10ed8b])
- **lsp:** per-method counters + kind=shutdown summary event (Job 4) ([63a26f5])
- **lsp:** kind=diagnostics histogram per validateAll (Job 3) ([572b376])
- **cli:** add `markspec init` subcommand (slice G1) ([b7e7abb])
- **lsp:** event log rotation (Job 6) ([92fa4b2])
- **lsp:** slow-event WARN flags via event_log (Job 2) ([c26feef])
- **lsp:** add default-on event log with perf-safe buffered writer ([2b7f35f])
- **cli:** add claude-code and opencode MCP install adapters ([9db9407])
- **cli:** --format text human renderer for markspec score ([4528ec2])
- **cli:** JSONL batch mode + exit-code mapping for markspec score ([746a751])
- **cli:** markspec score --text one-shot JSON mode ([f907008])
- **core:** re-export scoreText from core/lint barrel ([3362920])
- **core:** scoreText primitive for external requirement prose ([b5f7a33])
- **lsp:** add MARKSPEC_LSP_TIMING_LOG instrumentation ([cb814ae])
- **core:** record toolchain minVersion floor in markspec.lock ([5a155ec])
- **mcp:** rewrite profile_describe description with TRIGGER/PREFER ([7d1cefe])
- **mcp:** rewrite markspec_refresh description with TRIGGER/PREFER ([5bb7bc5])
- **mcp:** rewrite validate description with TRIGGER/PREFER/SKIP ([c3b52cc])
- **mcp:** rewrite entry_context description with TRIGGER/PREFER ([713a088])
- **mcp:** rewrite entry_search description with TRIGGER/PREFER/SKIP ([c097f2c])
- **mcp:** rewrite SERVER_INSTRUCTIONS with TRIGGER/PREFER/SKIP grammar
  ([967f045])
- **mcp:** soft-gate resources/read + resources/list when no MarkSpec project
  ([5199ec5])
- **mcp:** soft-gate every tool dispatch when no MarkSpec project found
  ([e856653])
- **mcp:** add detectMarkspecProject + Project.markspecDetected field
  ([900c6f6])
- **core:** wire corpus-scan $Identifier hook into runLint ([c4d0ba6]), closes
  502.
- **core:** add corpus-scan $Identifier index for Q500 hook ([e1e48da]), refs
  502.

### Refactoring

- **cli:** derive init MCP filenames from adapter.resolveConfigPath ([311b3fb]),
  closes 542.
- **lsp:** extract pure renderState in vscode status bar ([3ae32ee])
- **cli:** derive init's TARGET_NOT_EMPTY whitelist from plan outputs
  ([4e11fd3])
- **cli:** collapse scaffold*Forced helpers into forceWrite ([f200cdb]), closes
  543.
- **cli:** dedupe --profile parser by reusing parseProfileSpec ([6626a0e])
- **cli:** iterate INIT_CLIENT_IDS for --all-clients ([376ffcb])
- **lsp:** unify log channels through event_log; remove debug_log (Job 5)
  ([a462e81])

### Performance

- **lsp:** parallelize onInitialized parse loop with bounded concurrency
  ([9e86b8d])

[0.6.2]: https://github.com/driftsys/markspec/compare/v0.6.1...v0.6.2
[b8646af]: https://github.com/driftsys/markspec/commit/b8646af
[7b98a6d]: https://github.com/driftsys/markspec/commit/7b98a6d
[7e884b8]: https://github.com/driftsys/markspec/commit/7e884b8
[eb8de6a]: https://github.com/driftsys/markspec/commit/eb8de6a
[be36505]: https://github.com/driftsys/markspec/commit/be36505
[724c5ad]: https://github.com/driftsys/markspec/commit/724c5ad
[3e980c1]: https://github.com/driftsys/markspec/commit/3e980c1
[46143ae]: https://github.com/driftsys/markspec/commit/46143ae
[1dd0a5a]: https://github.com/driftsys/markspec/commit/1dd0a5a
[db6a30e]: https://github.com/driftsys/markspec/commit/db6a30e
[937f8fc]: https://github.com/driftsys/markspec/commit/937f8fc
[4cc3a1c]: https://github.com/driftsys/markspec/commit/4cc3a1c
[c75b5e1]: https://github.com/driftsys/markspec/commit/c75b5e1
[aa90370]: https://github.com/driftsys/markspec/commit/aa90370
[3bfd402]: https://github.com/driftsys/markspec/commit/3bfd402
[7a07407]: https://github.com/driftsys/markspec/commit/7a07407
[10add4a]: https://github.com/driftsys/markspec/commit/10add4a
[76a9c27]: https://github.com/driftsys/markspec/commit/76a9c27
[1534d66]: https://github.com/driftsys/markspec/commit/1534d66
[dc40333]: https://github.com/driftsys/markspec/commit/dc40333
[753bb72]: https://github.com/driftsys/markspec/commit/753bb72
[00d26f5]: https://github.com/driftsys/markspec/commit/00d26f5
[40bdca0]: https://github.com/driftsys/markspec/commit/40bdca0
[#544]: https://github.com/driftsys/markspec/issues/544
[a1b1bba]: https://github.com/driftsys/markspec/commit/a1b1bba
[72bae95]: https://github.com/driftsys/markspec/commit/72bae95
[626cfd5]: https://github.com/driftsys/markspec/commit/626cfd5
[2c5fc5c]: https://github.com/driftsys/markspec/commit/2c5fc5c
[b0cb50b]: https://github.com/driftsys/markspec/commit/b0cb50b
[29a584d]: https://github.com/driftsys/markspec/commit/29a584d
[efb34d9]: https://github.com/driftsys/markspec/commit/efb34d9
[c8ef013]: https://github.com/driftsys/markspec/commit/c8ef013
[54a2a68]: https://github.com/driftsys/markspec/commit/54a2a68
[f697b45]: https://github.com/driftsys/markspec/commit/f697b45
[3c545ef]: https://github.com/driftsys/markspec/commit/3c545ef
[2ff1afb]: https://github.com/driftsys/markspec/commit/2ff1afb
[71ef2a3]: https://github.com/driftsys/markspec/commit/71ef2a3
[097be05]: https://github.com/driftsys/markspec/commit/097be05
[a8a56d0]: https://github.com/driftsys/markspec/commit/a8a56d0
[511d163]: https://github.com/driftsys/markspec/commit/511d163
[f1698e2]: https://github.com/driftsys/markspec/commit/f1698e2
[f10ed8b]: https://github.com/driftsys/markspec/commit/f10ed8b
[63a26f5]: https://github.com/driftsys/markspec/commit/63a26f5
[572b376]: https://github.com/driftsys/markspec/commit/572b376
[b7e7abb]: https://github.com/driftsys/markspec/commit/b7e7abb
[92fa4b2]: https://github.com/driftsys/markspec/commit/92fa4b2
[c26feef]: https://github.com/driftsys/markspec/commit/c26feef
[2b7f35f]: https://github.com/driftsys/markspec/commit/2b7f35f
[9db9407]: https://github.com/driftsys/markspec/commit/9db9407
[4528ec2]: https://github.com/driftsys/markspec/commit/4528ec2
[746a751]: https://github.com/driftsys/markspec/commit/746a751
[f907008]: https://github.com/driftsys/markspec/commit/f907008
[3362920]: https://github.com/driftsys/markspec/commit/3362920
[b5f7a33]: https://github.com/driftsys/markspec/commit/b5f7a33
[cb814ae]: https://github.com/driftsys/markspec/commit/cb814ae
[5a155ec]: https://github.com/driftsys/markspec/commit/5a155ec
[7d1cefe]: https://github.com/driftsys/markspec/commit/7d1cefe
[5bb7bc5]: https://github.com/driftsys/markspec/commit/5bb7bc5
[c3b52cc]: https://github.com/driftsys/markspec/commit/c3b52cc
[713a088]: https://github.com/driftsys/markspec/commit/713a088
[c097f2c]: https://github.com/driftsys/markspec/commit/c097f2c
[967f045]: https://github.com/driftsys/markspec/commit/967f045
[5199ec5]: https://github.com/driftsys/markspec/commit/5199ec5
[e856653]: https://github.com/driftsys/markspec/commit/e856653
[900c6f6]: https://github.com/driftsys/markspec/commit/900c6f6
[c4d0ba6]: https://github.com/driftsys/markspec/commit/c4d0ba6
[e1e48da]: https://github.com/driftsys/markspec/commit/e1e48da
[311b3fb]: https://github.com/driftsys/markspec/commit/311b3fb
[3ae32ee]: https://github.com/driftsys/markspec/commit/3ae32ee
[4e11fd3]: https://github.com/driftsys/markspec/commit/4e11fd3
[f200cdb]: https://github.com/driftsys/markspec/commit/f200cdb
[6626a0e]: https://github.com/driftsys/markspec/commit/6626a0e
[376ffcb]: https://github.com/driftsys/markspec/commit/376ffcb
[a462e81]: https://github.com/driftsys/markspec/commit/a462e81
[9e86b8d]: https://github.com/driftsys/markspec/commit/9e86b8d

## [0.6.1] (2026-05-26)

### Bug Fixes

- **core:** correct body token positions for markdown files ([201c490]), closes
  [#514]
- **lsp:** vscode status bar spinner never stops after initial indexing
  ([ff6d422])
- **core:** load grammar WASM bytes via Deno.readFile for compiled binary compat
  ([bc82ea3]), closes [#513]

[0.6.1]: https://github.com/driftsys/markspec/compare/v0.6.0...v0.6.1
[201c490]: https://github.com/driftsys/markspec/commit/201c490
[#514]: https://github.com/driftsys/markspec/issues/514
[ff6d422]: https://github.com/driftsys/markspec/commit/ff6d422
[bc82ea3]: https://github.com/driftsys/markspec/commit/bc82ea3
[#513]: https://github.com/driftsys/markspec/issues/513

## [0.6.0] (2026-05-26)

### Features

- **lsp:** add textDocument/documentLink for Verified-by file paths ([861ba63])
- **core:** profile discipline-mode flag and mode-aware UX (ADR-017 Slice 5)
  ([8421322])
- **lsp:** add textDocument/inlayHint capability ([37f2798])
- **lsp:** add textDocument/codeLens capability ([961f82a])
- **core:** PA-3 slice 10 — Q300/Q301 passive voice + Q902 disable-unused
  (final) ([5663dd7])
- **cli:** mcp install — claude-desktop managed-block + vscode-mcp verify-only
  ([45d0529])
- **lsp:** add markspec/profile request and profileChanged notification
  ([c117275])
- **core:** PA-3 slice 9 — score roll-up + CLI/JSON output ([74bd36a])
- **core:** Discipline: override + Discipline-frozen: freeze attributes (ADR-017
  Slice 3) ([ea94787])
- **cli:** vscode lsp install — verify-and-report, drop `code
  --install-extension` ([c0ed7af])
- **core:** PA-3 slice 8 — INCOSE sentence rules Q306-Q312 + Q402 ([8764270])
- **core:** modal sentence rules MSL-Q200 and MSL-Q201 (PA-3 slice 7)
  ([94ccccf])
- **mcp:** advertise core-schema version in serverInfo.version ([6e8872f])
- **lsp:** add textDocument/formatting capability ([01acc26])
- **core:** EARS rules MSL-Q100–Q104 and offsetToRange extraction (PA-3 slice
  6) ([c179a9f])
- **core:** full C# parity across LSP server, VSCode client, and drift-guard
  ([75ba20c])
- **core:** wire C# language id through dispatch table ([ef66e07])
- **cli:** markspec lsp install --editor=neovim (Toolchain Tier 3 Slice A)
  ([f38bd75])
- **core:** MSL-Q500 xref-glossary-undefined (flagship) ([93f4144])
- **core:** profile extension of discipline registry (ADR-017 Slice 2)
  ([e46f0b0])
- **lsp:** typl hover and completion via corpus registry ([22bc96e])
- **core:** glossary-only subset resolver ([4b8eebb])
- **core:** add TypeScript / TSX / JavaScript grammar support ([17aff03])
- **core:** wire typl validation into validator and emit typeRegistry from
  compile ([0f3d709])
- **core:** typl corpus registry and cross-entry validator (TYPL-002/003/005)
  ([cfbc79b])
- **lsp:** sentence-range field on LintDiagnostic ([03ce490])
- **core:** parser populates Entry.types from typl inline backtick spans
  ([e1ae2fa])
- **core:** typl inline backtick surface adapter (extractTyplInlines)
  ([98ad72e])
- **core:** rule-based sentence segmenter for prose lint ([4612069])
- **core:** parser populates Entry.types from typl bullet-glossary items
  ([61022b6])
- **core:** typl bullet-glossary surface adapter (extractTyplBullets)
  ([7622a6c])
- **core:** bundled lexicon loader + profile lexicon plumbing ([a6baac9])
- **core:** parser populates Entry.types from typl fences ([71549c2])
- **core:** Entry.types field + typl diagnostic bridge ([c6e4cb1])
- **core:** expose extractTyplFences via core/typl namespace ([93e764e])
- **core:** typl fence surface adapter (extractTyplFences) ([1b2133e])
- **core:** typl parser foundation (PR 1 of 8) ([#431]) ([903aaaa])
- **core:** discipline registry and type/allocation classifier (ADR-017 Slice 1)
  ([#432]) ([3017c0a])
- **core:** add sync.lastConflictAt + build.lockHash to EntryProperties
  ([b1b4703])
- **lsp:** code actions for MSL-L010, MSL-S002, MSL-S003, MSL-S010 ([6f9ae3f])
- **lsp:** load markspec.lock at init (no read consumers yet) ([8ce260f])
- **cli:** hook runs lock --check; format emits MSL-L011 stale-pin info
  ([9370b1c])
- **cli:** markspec sync {status, log, show} (read-only) ([325cdac])
- **cli:** markspec lock --update + markspec compile --frozen (MSL-L201)
  ([e7c4a7e])
- **cli:** markspec lock --check (CI mode, MSL-L201/L2xx) ([4515dc8])
- **cli:** markspec lock command (basic write) ([8c95467])
- **core:** re-export lock + sync from core/mod.ts (public boundary) ([b0db489])
- **core:** lockfile drift detection (MSL-L202/L203/L210/L211/L212) ([1611cab])
- **core:** resolveUpstreams composition + canonical edge integration
  ([2f68790])
- **core:** resolveBoundEntries with sync mapping integration (MSL-S021)
  ([2ce69c6])
- **core:** resolveProfileChain (with readFile) + resolveRegistries
  (MSL-L101/L102) ([9654834])
- **core:** resolveReferences with Reference-url fetch + MSL-L010/L101
  ([756a5cc])
- **core:** lock/ barrel + resolveUpstreams type surface ([1343f64])
- **core:** sync module barrel ([276eeb7])
- **core:** sync status aggregation by remote_state ([985c986])
- **core:** NDJSON sync log encode/decode (pure) ([4487d59])
- **core:** locked-attribute inference from mapping.yaml ([4ab3e0d])
- **core:** sync mapping.yaml schema + cross-system validation (MSL-S001-S005,
  S020) ([5890d2a])
- **core:** canonical edge model + RFC-8785 hash for lockfile (OQ4) ([9f49c65])
- **core:** sha256:* hash helpers for lockfile (Web Crypto) ([8feb8ba])
- **core:** TOML parser for markspec.lock (MSL-L001/L002/L003) ([3b9e704])
- **core:** deterministic TOML serializer for markspec.lock ([b887b9f])
- **core:** lockfile model types (lock/model.ts) ([8692a38])
- **core:** source.* properties on every compiled entry (#nextgen-v1)
  ([ad00333])
- **core:** LineMap for source-file doc-comment entries ([#409]) ([9080877])
- **core:** set Entry.bodyTokens to [] in parser/source.ts (story 3 follow-up)
  ([291a4dc])
- **core:** wire extractBodyTokens into parser/markdown.ts ([c68fcea])
- **core:** add Entry.bodyTokens field (ADR-016) ([b7336ae])
- **core:** suppress modal/EARS/entity-ref inside verbatim regions ([c739a5e])
- **core:** extract Gherkin section + step tokens from feature fences
  ([5823b24])
- **core:** extract inline-code tokens from mdast ([9faa9ab])
- **core:** extract entity-ref tokens with case classification ([870c4e6])
- **core:** extract EARS-trigger tokens ([82abb89])
- **core:** extract modal tokens in body_tokens.ts ([ed4dd58])
- **core:** stub body_tokens.ts module skeleton ([79af796])
- **core:** export body-token types from core/mod.ts ([a5eb0e8])
- **core:** add BodyToken and BodyTokenKind types (ADR-016) ([f6520ca])

### Bug Fixes

- **core:** slice 10 review issues — Q902 unknown-code guard + passive
  refinements ([61fcae7])
- **core:** hash only viewed bytes in sha256Bytes, not full backing buffer
  ([d3da38d]), fixes [#492]
- **cli:** trim trailing blank line in removeLuaBlock as documented ([01b802e]),
  fixes [#480]
- **core:** hash only viewed bytes in sha256Bytes, not full backing buffer
  ([2aeb4e1]), fixes [#492]
- **deps:** bump web-tree-sitter to ^0.25 for ABI v15 support ([777c386]), fixes
  [#427]
- **core:** emit warning for empty CSV elements in attribute values ([0d6bfcc])
- **core:** Q309 per-occurrence comma exception + Q306 comment + co-fire test
  ([d516a3d])
- **core:** emit TYPL-006 diagnostic for unterminated regex literal ([687e4e6]),
  fixes [#449]
- **core:** MSL-Q500 protected-keyword extension + file-absolute range
  ([78a3b1c])
- **repo:** activate MarkSpec LSP on TypeScript / TSX / JavaScript files
  ([d8da880])
- **core:** resolve PR4 rebase conflicts in markdown parser tests and fmt
  ([2834992])
- **core:** MODAL_RE recognizes shall not / must not compounds ([148e0c3])
- **render:** add bodyTokens to test entry fixtures (ADR-016) ([bc88254])
- **core:** remove unnecessary async wrapper in bodyTokens smoke test
  ([6c9b2f2])
- **core:** remove dead inMathFence toggle in body_tokens.ts ([c3b27da])
- **repo:** unblock markdownlint on CHANGELOG.md and ADR-016 ([d75fa08])

### Refactoring

- **core:** replace unsafe casts and JSON.stringify in typl module ([c955e2b]),
  fixes [#448], [#460]
- **core:** share extractHeadingText + parallelize glossary file reads
  ([c6cc395])
- **lsp:** consume Entry.bodyTokens for body keywords (ADR-016 Dec 8)
  ([04ef3ff])
- **core:** drop EntityRef from core/mod.ts exports ([82e610f])
- **core:** delete Entry.entityRefs and EntityRef (ADR-016 Decision 4)
  ([6ece209])
- **core:** delete marker types + simplify InlineContent (ADR-016 Decision 5)
  ([26bb1ee])
- **core:** delete parser/entity_refs.ts (folded into body_tokens.ts)
  ([62751a7])
- **core:** delete extractMarkersFromText from ast/build.ts ([e20566b])
- **core:** drop marker re-derivation from ast/normalize.ts ([8958759])
- **core:** MSL-M060 reads Entry.bodyTokens (ADR-016) ([91373b6])

### Documentation

- **release:** prep 0.6.0 — refresh stale CLI / spec / guide content
  ([a4c7925])
- **spec:** mark LSP feature additions §10 Q[#2] resolved ([d6dc21a])
- **spec:** align LSP feature additions §5.1 codeLens label with implementation
  ([8c20a98])
- **spec:** align LSP feature additions §4 with implementation ([ea676af])
- **core:** list C# under supported tree-sitter grammars ([c5ac474])
- **spec:** promote Reference-url to core universal attribute on Reference
  entries ([32afda5])
- **repo:** typl language reference, user guide, and example showcase (PR 8 of
  8) ([bac8925])
- **repo:** ADR-020 final sign-off pass — Status: Accepted ([ba9f7a2])
- **spec:** VS Code authoring experience spec (draft) ([423b003])
- **lsp:** clarify LintDiagnostic.range semantics + import SourceRange
  ([68f6186])
- **repo:** renumber prose-analysis ADR from 020 to 021 ([e046ff5])
- **spec:** LSP feature additions — formatting, markspec/profile, inline
  surfaces (draft) ([4a107c3])
- **spec:** ratify §8 Q2 — project.yaml counts as a workspace marker
  ([e60e381])
- **core:** document lexicon loader's Deno.* exception and internal scope
  ([e700213])
- **repo:** ADR-020 — prose-analysis flagship build (Stage-2 PA-3) ([e464487])
- **spec:** move background index cache out of project tree ([#434]) ([9f59d7b])
- **spec:** move background index cache out of project tree ([9907331])
- **spec:** resolve 11 v1.0 blocker open questions across 3 specs ([#430])
  ([e87debe])
- **docs:** ADR-012 catalogue rows for MSL-L (lockfile) + MSL-S (sync) families
  ([993e4d8])
- **docs:** ADR-019 — lockfile and external sync design decisions for v1.0
  ([c1761aa])
- **spec:** resolve external-sync spec OQs (drop newest-wins, multi-system
  rules, sync CLI) ([c6d7f93])
- **spec:** resolve lockfile spec OQs (defer vendor post-1.0, canonical edges,
  pin-exactly) ([72282e6])
- **spec:** promote Reference-url to core universal attribute on Reference
  entries ([f0664db])
- **repo:** ADR-017 + ADR-018 — discipline classification + SSOT (Accepted,
  R3) ([#424]) ([7638b1a])
- **docs:** reference Entry.bodyTokens in EARS/Gherkin/prose-review skills
  ([0ee7e1b])
- **repo:** CHANGELOG entry for ADR-016 body-token AST (story 2) ([3deb4e3])
- **core:** update body_blocks_test.ts comment to reference ADR-016 ([46ec804])
- **core:** document feature fence info-string in FeatureNode JSDoc ([bb8d100])
- **repo:** ADR-016 body-token AST — promote inline constructs to first-class
  parser tokens ([7ebe55a])

### Performance

- **core:** avoid double mdast parse in body_tokens.ts ([7d5cf75]), fixes [#450]

[0.6.0]: https://github.com/driftsys/markspec/compare/v0.5.3...v0.6.0
[861ba63]: https://github.com/driftsys/markspec/commit/861ba63
[8421322]: https://github.com/driftsys/markspec/commit/8421322
[37f2798]: https://github.com/driftsys/markspec/commit/37f2798
[961f82a]: https://github.com/driftsys/markspec/commit/961f82a
[5663dd7]: https://github.com/driftsys/markspec/commit/5663dd7
[45d0529]: https://github.com/driftsys/markspec/commit/45d0529
[c117275]: https://github.com/driftsys/markspec/commit/c117275
[74bd36a]: https://github.com/driftsys/markspec/commit/74bd36a
[ea94787]: https://github.com/driftsys/markspec/commit/ea94787
[c0ed7af]: https://github.com/driftsys/markspec/commit/c0ed7af
[8764270]: https://github.com/driftsys/markspec/commit/8764270
[94ccccf]: https://github.com/driftsys/markspec/commit/94ccccf
[6e8872f]: https://github.com/driftsys/markspec/commit/6e8872f
[01acc26]: https://github.com/driftsys/markspec/commit/01acc26
[c179a9f]: https://github.com/driftsys/markspec/commit/c179a9f
[75ba20c]: https://github.com/driftsys/markspec/commit/75ba20c
[ef66e07]: https://github.com/driftsys/markspec/commit/ef66e07
[f38bd75]: https://github.com/driftsys/markspec/commit/f38bd75
[93f4144]: https://github.com/driftsys/markspec/commit/93f4144
[e46f0b0]: https://github.com/driftsys/markspec/commit/e46f0b0
[22bc96e]: https://github.com/driftsys/markspec/commit/22bc96e
[4b8eebb]: https://github.com/driftsys/markspec/commit/4b8eebb
[17aff03]: https://github.com/driftsys/markspec/commit/17aff03
[0f3d709]: https://github.com/driftsys/markspec/commit/0f3d709
[cfbc79b]: https://github.com/driftsys/markspec/commit/cfbc79b
[03ce490]: https://github.com/driftsys/markspec/commit/03ce490
[e1ae2fa]: https://github.com/driftsys/markspec/commit/e1ae2fa
[98ad72e]: https://github.com/driftsys/markspec/commit/98ad72e
[4612069]: https://github.com/driftsys/markspec/commit/4612069
[61022b6]: https://github.com/driftsys/markspec/commit/61022b6
[7622a6c]: https://github.com/driftsys/markspec/commit/7622a6c
[a6baac9]: https://github.com/driftsys/markspec/commit/a6baac9
[71549c2]: https://github.com/driftsys/markspec/commit/71549c2
[c6e4cb1]: https://github.com/driftsys/markspec/commit/c6e4cb1
[93e764e]: https://github.com/driftsys/markspec/commit/93e764e
[1b2133e]: https://github.com/driftsys/markspec/commit/1b2133e
[903aaaa]: https://github.com/driftsys/markspec/commit/903aaaa
[#431]: https://github.com/driftsys/markspec/issues/431
[3017c0a]: https://github.com/driftsys/markspec/commit/3017c0a
[#432]: https://github.com/driftsys/markspec/issues/432
[b1b4703]: https://github.com/driftsys/markspec/commit/b1b4703
[6f9ae3f]: https://github.com/driftsys/markspec/commit/6f9ae3f
[8ce260f]: https://github.com/driftsys/markspec/commit/8ce260f
[9370b1c]: https://github.com/driftsys/markspec/commit/9370b1c
[325cdac]: https://github.com/driftsys/markspec/commit/325cdac
[e7c4a7e]: https://github.com/driftsys/markspec/commit/e7c4a7e
[4515dc8]: https://github.com/driftsys/markspec/commit/4515dc8
[8c95467]: https://github.com/driftsys/markspec/commit/8c95467
[b0db489]: https://github.com/driftsys/markspec/commit/b0db489
[1611cab]: https://github.com/driftsys/markspec/commit/1611cab
[2f68790]: https://github.com/driftsys/markspec/commit/2f68790
[2ce69c6]: https://github.com/driftsys/markspec/commit/2ce69c6
[9654834]: https://github.com/driftsys/markspec/commit/9654834
[756a5cc]: https://github.com/driftsys/markspec/commit/756a5cc
[1343f64]: https://github.com/driftsys/markspec/commit/1343f64
[276eeb7]: https://github.com/driftsys/markspec/commit/276eeb7
[985c986]: https://github.com/driftsys/markspec/commit/985c986
[4487d59]: https://github.com/driftsys/markspec/commit/4487d59
[4ab3e0d]: https://github.com/driftsys/markspec/commit/4ab3e0d
[5890d2a]: https://github.com/driftsys/markspec/commit/5890d2a
[9f49c65]: https://github.com/driftsys/markspec/commit/9f49c65
[8feb8ba]: https://github.com/driftsys/markspec/commit/8feb8ba
[3b9e704]: https://github.com/driftsys/markspec/commit/3b9e704
[b887b9f]: https://github.com/driftsys/markspec/commit/b887b9f
[8692a38]: https://github.com/driftsys/markspec/commit/8692a38
[ad00333]: https://github.com/driftsys/markspec/commit/ad00333
[9080877]: https://github.com/driftsys/markspec/commit/9080877
[#409]: https://github.com/driftsys/markspec/issues/409
[291a4dc]: https://github.com/driftsys/markspec/commit/291a4dc
[c68fcea]: https://github.com/driftsys/markspec/commit/c68fcea
[b7336ae]: https://github.com/driftsys/markspec/commit/b7336ae
[c739a5e]: https://github.com/driftsys/markspec/commit/c739a5e
[5823b24]: https://github.com/driftsys/markspec/commit/5823b24
[9faa9ab]: https://github.com/driftsys/markspec/commit/9faa9ab
[870c4e6]: https://github.com/driftsys/markspec/commit/870c4e6
[82abb89]: https://github.com/driftsys/markspec/commit/82abb89
[ed4dd58]: https://github.com/driftsys/markspec/commit/ed4dd58
[79af796]: https://github.com/driftsys/markspec/commit/79af796
[a5eb0e8]: https://github.com/driftsys/markspec/commit/a5eb0e8
[f6520ca]: https://github.com/driftsys/markspec/commit/f6520ca
[61fcae7]: https://github.com/driftsys/markspec/commit/61fcae7
[d3da38d]: https://github.com/driftsys/markspec/commit/d3da38d
[#492]: https://github.com/driftsys/markspec/issues/492
[01b802e]: https://github.com/driftsys/markspec/commit/01b802e
[#480]: https://github.com/driftsys/markspec/issues/480
[2aeb4e1]: https://github.com/driftsys/markspec/commit/2aeb4e1
[777c386]: https://github.com/driftsys/markspec/commit/777c386
[#427]: https://github.com/driftsys/markspec/issues/427
[0d6bfcc]: https://github.com/driftsys/markspec/commit/0d6bfcc
[d516a3d]: https://github.com/driftsys/markspec/commit/d516a3d
[687e4e6]: https://github.com/driftsys/markspec/commit/687e4e6
[#449]: https://github.com/driftsys/markspec/issues/449
[78a3b1c]: https://github.com/driftsys/markspec/commit/78a3b1c
[d8da880]: https://github.com/driftsys/markspec/commit/d8da880
[2834992]: https://github.com/driftsys/markspec/commit/2834992
[148e0c3]: https://github.com/driftsys/markspec/commit/148e0c3
[bc88254]: https://github.com/driftsys/markspec/commit/bc88254
[6c9b2f2]: https://github.com/driftsys/markspec/commit/6c9b2f2
[c3b27da]: https://github.com/driftsys/markspec/commit/c3b27da
[d75fa08]: https://github.com/driftsys/markspec/commit/d75fa08
[c955e2b]: https://github.com/driftsys/markspec/commit/c955e2b
[#448]: https://github.com/driftsys/markspec/issues/448
[#460]: https://github.com/driftsys/markspec/issues/460
[c6cc395]: https://github.com/driftsys/markspec/commit/c6cc395
[04ef3ff]: https://github.com/driftsys/markspec/commit/04ef3ff
[82e610f]: https://github.com/driftsys/markspec/commit/82e610f
[6ece209]: https://github.com/driftsys/markspec/commit/6ece209
[26bb1ee]: https://github.com/driftsys/markspec/commit/26bb1ee
[62751a7]: https://github.com/driftsys/markspec/commit/62751a7
[e20566b]: https://github.com/driftsys/markspec/commit/e20566b
[8958759]: https://github.com/driftsys/markspec/commit/8958759
[91373b6]: https://github.com/driftsys/markspec/commit/91373b6
[a4c7925]: https://github.com/driftsys/markspec/commit/a4c7925
[d6dc21a]: https://github.com/driftsys/markspec/commit/d6dc21a
[#2]: https://github.com/driftsys/markspec/issues/2
[8c20a98]: https://github.com/driftsys/markspec/commit/8c20a98
[ea676af]: https://github.com/driftsys/markspec/commit/ea676af
[c5ac474]: https://github.com/driftsys/markspec/commit/c5ac474
[32afda5]: https://github.com/driftsys/markspec/commit/32afda5
[bac8925]: https://github.com/driftsys/markspec/commit/bac8925
[ba9f7a2]: https://github.com/driftsys/markspec/commit/ba9f7a2
[423b003]: https://github.com/driftsys/markspec/commit/423b003
[68f6186]: https://github.com/driftsys/markspec/commit/68f6186
[e046ff5]: https://github.com/driftsys/markspec/commit/e046ff5
[4a107c3]: https://github.com/driftsys/markspec/commit/4a107c3
[e60e381]: https://github.com/driftsys/markspec/commit/e60e381
[e700213]: https://github.com/driftsys/markspec/commit/e700213
[e464487]: https://github.com/driftsys/markspec/commit/e464487
[9f59d7b]: https://github.com/driftsys/markspec/commit/9f59d7b
[#434]: https://github.com/driftsys/markspec/issues/434
[9907331]: https://github.com/driftsys/markspec/commit/9907331
[e87debe]: https://github.com/driftsys/markspec/commit/e87debe
[#430]: https://github.com/driftsys/markspec/issues/430
[993e4d8]: https://github.com/driftsys/markspec/commit/993e4d8
[c1761aa]: https://github.com/driftsys/markspec/commit/c1761aa
[c6d7f93]: https://github.com/driftsys/markspec/commit/c6d7f93
[72282e6]: https://github.com/driftsys/markspec/commit/72282e6
[f0664db]: https://github.com/driftsys/markspec/commit/f0664db
[7638b1a]: https://github.com/driftsys/markspec/commit/7638b1a
[#424]: https://github.com/driftsys/markspec/issues/424
[0ee7e1b]: https://github.com/driftsys/markspec/commit/0ee7e1b
[3deb4e3]: https://github.com/driftsys/markspec/commit/3deb4e3
[46ec804]: https://github.com/driftsys/markspec/commit/46ec804
[bb8d100]: https://github.com/driftsys/markspec/commit/bb8d100
[7ebe55a]: https://github.com/driftsys/markspec/commit/7ebe55a
[7d5cf75]: https://github.com/driftsys/markspec/commit/7d5cf75
[#450]: https://github.com/driftsys/markspec/issues/450

## [0.5.3] (2026-05-23)

### Refactoring

- **repo:** hoist provider imports and tighten return contract ([bf90957])
- **repo:** correct prompt indentation and tighten exhaustiveness ([b5e12ae])
- **lsp:** clarify trailer-key trigger docs and tighten tests ([976ebc6])
- **lsp:** type the scaffold resolve data payload ([cdadbff])
- **lsp:** document ulidProvider param and tighten tests ([cad2a36])

### Bug Fixes

- **release:** exclude compiled tests from VSIX, document bin/ omission
  ([1646cff])
- **repo:** un-skip Windows tests and support cross-drive doc build ([15cddea]),
  closes 406. Replaces synthetic POSIX path fixtures ("/proj/foo.md") in 54
unit
  tests with platform-native paths built via @std/path's resolve() +
join(),
  removing the corresponding { ignore: Deno.build.os === "windows" }
skips
  introduced by PR #405.

Also fixes markspec doc build on Windows when the
  source document lives on
a different drive than the bundled markspec-typst
  package (typical CI
- **repo:** thread document URI through inline completion provider ([8ab87f7])
- **repo:** tighten inline classifier (full-line title match, trailer skip)
  ([63320db])
- **lsp:** address formal-review findings (resolve format, snippet escaping)
  ([a94aef4])
- **mcp:** case-insensitive root prefix match on Windows ([21c7b19])
- **repo:** use Test-Checksum verb in install.ps1 ([90803ae])
- **core:** split multi-value locator-bearing links (Derived-from) ([d22c94e])
- **core:** apply profile attribute scope in compiler and LSP validation
  ([bb40072])
- **core:** resolve profile types to their core parent in type resolution
  ([80a9703])

### Documentation

- **repo:** park homeless spec files and surface template directory ([f188904])

### Features

- **repo:** register MarkSpec inline AI completion provider ([bff70fa])
- **repo:** inline completion provider with model injection ([7bb705c])
- **repo:** add prompt builder for inline AI completion ([165a8a7])
- **repo:** add inline-completion cursor context classifier ([907c594])
- **repo:** add inline-completion configuration entries ([b45754a])
- **lsp:** suggest trailer attribute keys in entry trailer region ([0afc920])
- **lsp:** resolve scaffold completions with monotonic next-id ([15938a9])
- **lsp:** stamp real ULID in block-scaffold completions ([abb6347])
- **repo:** VS Code source-view entry rendering ([e0caa81])
- **repo:** native Windows support across CLI, LSP, and installer ([4d5df8c]),
  closes 403. Follow-up #406 tracks refactoring the Windows-skipped
unit
  tests.

Delivers the seven stories from `docs/product/windows-support.md`:

*
  **STK-WIN-0002 — File URIs round-trip on Windows.** `pathToUri` /
 
  `uriToPath` use `@std/path`'s platform-aware `toFileUrl` /
  `fromFileUrl`.
  Same fix in `cli/commands/doc.ts`, every e2e helper
  that built `file://`
  URIs by string concatenation, and 11 test
  files that built `CLI_ENTRY` via
  `new URL(...).pathname`.
* **STK-WIN-0003 — Path construction is
  platform-aware.**
  `walkDirectory`, `walkFs`, `book.ts`, `render/includes`,
  `mcp/tools/validate`, and `mcp/path.relativeToRoot` use `@std/path`
  `join` /
  `isAbsolute` / `SEPARATOR` rather than `${dir}/${name}`.
 
  `core/parser/mod.isReferencesDocument` uses `basename` plus a
 
  separator-agnostic regex. `render/mod.longestCommonDirectory`
  delegates to
  `@std/path`'s `common`.
* **STK-WIN-0004 — CRLF normalisation at the parse
  boundary.** Line
  endings normalise to LF in `parseFile`, `parse`,
  `buildBodyAst`, and the formatter detects the source's convention and restores
  it
  on write-back. AST-fidelity matrix stays at surface 0/58.
*
  **STK-WIN-0001 / STK-WIN-0007 — Windows CI matrix.** `ci.yaml`'s
  `test`
  job runs on `ubuntu`, `windows`, and `macos`
  (`fail-fast: false`).
*
  **STK-WIN-0006 — PowerShell installer.** `install.ps1` mirrors
 
  `install.sh`: GitHub release fetch, SHA-256 verification, `tar`
  extraction
  to `$HOME\.local\bin` (override via
  `MARKSPEC_INSTALL_DIR`). A
  `windows-latest` CI job parses the
  script via the PowerShell parser.
*
  **STK-WIN-0005 — VSCode end-to-end checklist.** New
 
  `editors/vscode/README.md` with a 13-row manual smoke-test
  checklist plus
  CRLF and path-handling spot checks.
* **STK-WIN-0008 — Windows install path
  documented.**
  `docs/guide/installation.md` documents the Windows PowerShell

   install path with the SmartScreen / signing caveat. `README.md`
  links to
  it. `bootstrap` keeps WSL guidance for contributors and
  points end users at
  `install.ps1`.
- **core:** support named {scope} segments in display-id patterns ([30d5170])
- **core:** accept grouped enum and label value lists ([6b6938d])

[0.5.3]: https://github.com/driftsys/markspec/compare/v0.5.2...v0.5.3
[bf90957]: https://github.com/driftsys/markspec/commit/bf90957
[b5e12ae]: https://github.com/driftsys/markspec/commit/b5e12ae
[976ebc6]: https://github.com/driftsys/markspec/commit/976ebc6
[cdadbff]: https://github.com/driftsys/markspec/commit/cdadbff
[cad2a36]: https://github.com/driftsys/markspec/commit/cad2a36
[1646cff]: https://github.com/driftsys/markspec/commit/1646cff
[15cddea]: https://github.com/driftsys/markspec/commit/15cddea
[8ab87f7]: https://github.com/driftsys/markspec/commit/8ab87f7
[63320db]: https://github.com/driftsys/markspec/commit/63320db
[a94aef4]: https://github.com/driftsys/markspec/commit/a94aef4
[21c7b19]: https://github.com/driftsys/markspec/commit/21c7b19
[90803ae]: https://github.com/driftsys/markspec/commit/90803ae
[d22c94e]: https://github.com/driftsys/markspec/commit/d22c94e
[bb40072]: https://github.com/driftsys/markspec/commit/bb40072
[80a9703]: https://github.com/driftsys/markspec/commit/80a9703
[f188904]: https://github.com/driftsys/markspec/commit/f188904
[bff70fa]: https://github.com/driftsys/markspec/commit/bff70fa
[7bb705c]: https://github.com/driftsys/markspec/commit/7bb705c
[165a8a7]: https://github.com/driftsys/markspec/commit/165a8a7
[907c594]: https://github.com/driftsys/markspec/commit/907c594
[b45754a]: https://github.com/driftsys/markspec/commit/b45754a
[0afc920]: https://github.com/driftsys/markspec/commit/0afc920
[15938a9]: https://github.com/driftsys/markspec/commit/15938a9
[abb6347]: https://github.com/driftsys/markspec/commit/abb6347
[e0caa81]: https://github.com/driftsys/markspec/commit/e0caa81
[4d5df8c]: https://github.com/driftsys/markspec/commit/4d5df8c
[30d5170]: https://github.com/driftsys/markspec/commit/30d5170
[6b6938d]: https://github.com/driftsys/markspec/commit/6b6938d

## [0.5.2] (2026-05-20)

### Documentation

- **book:** fix upskill install command and document global flag ([ce442da])

[0.5.2]: https://github.com/driftsys/markspec/compare/v0.5.1...v0.5.2
[ce442da]: https://github.com/driftsys/markspec/commit/ce442da

## [0.5.1] (2026-05-20)

### Refactoring

- **core:** brand DisplayId and Ulid types ([764e598])
- **core:** type ast/build.ts mdast nodes ([5f941f8])
- **cli:** extract per-command files from main.ts ([bbb997d])
- **core:** consolidate duplicated constants and helpers ([01269a4])

### Features

- **core:** populate git.* properties on compiled entries ([d79bcfb])
- **core:** activate bundled default profile in loadProfileForCommand
  ([8885e20])
- **core:** parse default-profile opt-out key in .markspec.yaml ([2f0fe9d])
- **core:** splice bundled default as implicit chain root in loadChain
  ([9604e57])
- **core:** add embedded default-profile manifest and builtin specifier
  ([db4466b])
- **core:** open LinkKind for profile extension ([fa90cc1])

### Documentation

- **docs:** note bundled-default mechanism shipped; §7.1 deferred ([95955af])
- **docs:** implementation plan for bundled default profile ([693dada])
- **docs:** design for bundled default profile auto-registration ([3d1e2ed])
- **spec:** add Model Reference book, overhaul guide, retire compile-output spec
  ([da59107])
- **repo:** escape CLI argument placeholders in CHANGELOG to fix MD033
  ([8d5ceb0])

### Bug Fixes

- **mcp:** validate tool labels the leaf profile, not the bundled default
  ([ac5d389])
- **mcp:** present leaf profile as active; reconcile suite for bundled default
  ([c10b374])
- **cli:** profile show/doctor headline the leaf tier, list the chain
  ([39bf6bf])
- **spec:** correct Id: code example and qualify MSL-Q020 as planned ([ff530f3])

### Performance

- **lsp:** incremental workspace index update ([904f673])
- **core:** pre-split parser lines, eliminate double-parse, bound compiler reads
  ([5171d0d])

[0.5.1]: https://github.com/driftsys/markspec/compare/v0.5.0...v0.5.1
[764e598]: https://github.com/driftsys/markspec/commit/764e598
[5f941f8]: https://github.com/driftsys/markspec/commit/5f941f8
[bbb997d]: https://github.com/driftsys/markspec/commit/bbb997d
[01269a4]: https://github.com/driftsys/markspec/commit/01269a4
[d79bcfb]: https://github.com/driftsys/markspec/commit/d79bcfb
[8885e20]: https://github.com/driftsys/markspec/commit/8885e20
[2f0fe9d]: https://github.com/driftsys/markspec/commit/2f0fe9d
[9604e57]: https://github.com/driftsys/markspec/commit/9604e57
[db4466b]: https://github.com/driftsys/markspec/commit/db4466b
[fa90cc1]: https://github.com/driftsys/markspec/commit/fa90cc1
[95955af]: https://github.com/driftsys/markspec/commit/95955af
[693dada]: https://github.com/driftsys/markspec/commit/693dada
[3d1e2ed]: https://github.com/driftsys/markspec/commit/3d1e2ed
[da59107]: https://github.com/driftsys/markspec/commit/da59107
[8d5ceb0]: https://github.com/driftsys/markspec/commit/8d5ceb0
[ac5d389]: https://github.com/driftsys/markspec/commit/ac5d389
[c10b374]: https://github.com/driftsys/markspec/commit/c10b374
[39bf6bf]: https://github.com/driftsys/markspec/commit/39bf6bf
[ff530f3]: https://github.com/driftsys/markspec/commit/ff530f3
[904f673]: https://github.com/driftsys/markspec/commit/904f673
[5171d0d]: https://github.com/driftsys/markspec/commit/5171d0d

## [0.5.0] (2026-05-19)

### Documentation

- **docs:** restructure guide/ to 8-chapter layout per markspec-user-docs.md
  spec ([1bd8ae2])
- **spec:** compile output, lockfile, indexing & external sync (Prompt 7)
  ([ecd65af])
- **spec:** prose analysis & requirement-quality lint (Prompt 5) ([6868191])
- **spec:** Stage-1 user documentation spec (Prompt 4) ([22a9aaf])
- **spec:** toolchain distribution & e2e test strategy (Prompt 3) ([f7ac9b4])
- **spec:** profile schema & listing directives (Prompt 2) ([b7cbe30])
- **repo:** design — Formatting Fidelity epic (honor spec §5 via the AST)
  ([3322cb6])
- **repo:** ADR-014 canonical body-AST + ADR-012 amendment (Path A PR 7)
  ([53a4747])
- **repo:** canonical body-AST implementation plan (Prompt-1 Path A) ([1b26768])
- **repo:** design spec for canonical body-AST (Prompt-1 review Path A)
  ([9179d31])
- **repo:** ADR-013 — document directive is a formatter concern, not step 7
  ([87e2197])
- **repo:** ADR-012 phased adoption of nextgen diagnostic-code scheme
  ([fd19103])
- **repo:** sync AGENTS.md LSP section with current modules ([7195338])
- **spec:** land Prompt 1 — markspec core data model ([d48d65e])
- **docs:** rewrite cheatsheet for two-shape entry model (ADR-009) ([cf893f0])
- **repo:** escape inline-HTML-looking CSS class names in v0.4.0 changelog
  ([9cd2c9e])

### Refactoring

- **core:** rename EntryShape identified|referenced -> Authored|Reference
  ([#352]) ([1202d94])
- **core:** finish FENCE_RE dedup via shared walkProseLines/FENCE_RE ([4344a51])
- **core:** tighten Caused-by + empty-Type diagnostic quality ([2f2c1eb])
- **core:** consolidate ATTRIBUTE_CATALOG + dedupe URL regex ([5d13903])
- **core:** extract walkProseLines helper, dedupe FENCE_RE copies ([c094644])
- **core:** share type-resolution between trace and per-type passes ([b95b605])

### Features

- **core:** populate file.* properties on compiled entries ([d986786])
- **core:** profile descriptions & progressive discovery ([#390]) ([d3f20be])
- **skills:** add markspec-core upskill bundle ([#365]) ([f090255])
- **core:** toolchain Tier 2 — lsp/mcp install --print-only, adapter registry
  ([#364]) ([8f076ce])
- **core:** prose-analysis PA-1 — lint subcommand, MSL-Q
  lexicon/struct/suppression rules ([#362]) ([b97779a])
- **core:** toolchain Tier 1 — CORE_SCHEMA_VERSION, LSP serverInfo,
  completions ([#363]) ([42cb5c9])
- **core:** compile-output Tier 2 — NDJSON streams, entries.idx, split
  threshold ([b5a09a9])
- **core:** compile-output Tier 1 — manifest.json writer, --output flag,
  sync.* strip guard ([#359]) ([4b679e9])
- **core:** profile-schema Tier 2 — extends replaces shape, remove
  identified/referenced scope ([6b05f8c])
- **core:** listing-directives — glossary, Id schemes, validation
  (MSL-L010-050) ([#357]) ([0249d49])
- **core:** profile-schema Tier 1 — markspec-schema pin, PROFILE-TYPE-005,
  Authored-only pattern guard ([#356]) ([5b46d74])
- **core:** implement spec section 4.1/4.2 parser and identity diagnostics
  (MSL-P0xx/I0xx) ([#354]) ([a095e5a])
- **core:** SP3 AST-equivalence formatting contract — RESIDUAL=0/58 ([#353])
  ([4b5dac5])
- **core:** faithful body-AST builder — preserve §5.1 inline prose (SP2)
  ([#351]) ([3501b1c])
- **repo:** SP1 — AST fidelity-matrix harness, catalogue, and staleness gate
  ([a69448f])
- **core:** MSL-B044 + MSL-C072 on the body AST (Path A PR 6) ([6c5042e])
- **core:** migrate body-consuming validators to entry.bodyAst (PR 5)
  ([f54e844])
- **core:** route formatter body emission through the AST (Path A PR 4)
  ([ebb74d5])
- **core:** body-AST renderer + byte-identical equivalence gate (Path A PR 3)
  ([71da900])
- **core:** mdast → BodyBlock[] builder; additive Entry.bodyAst (Path A PR 2)
  ([7b4f35b])
- **core:** canonical body-AST node type contract (Path A PR 1) ([5baac00])
- **core:** MSL-T024 — type-specific attr on an unresolved-type entry
  ([9125a00])
- **lsp:** code action quick fix for MSL-A012 ([9fce224])
- **lsp:** code action quick fix for MSL-A011 ([8c6872d])
- **lsp:** code action quick fix for MSL-A013 ([5255341])
- **lsp:** code action quick fix for MSL-T020 ([5124ef5])
- **lsp:** code action quick fix for MSL-A030 ([77f2c49])
- **lsp:** code action quick fix for MSL-M060 ([957a53c])
- **lsp:** document highlights for display IDs ([98e591c])
- **lsp:** folding ranges for entry blocks ([37d98fb])
- **lsp:** prepareRename for tighter rename UX ([eaa1dd1])
- **cli:** markspec export csv ([47f8008])
- **cli:** implement markspec insert <type> <file> ([26a5110])
- **cli:** implement markspec export <format> for json + yaml ([a025ada])
- **cli:** implement markspec create <type> <paths...> ([9d8ad2f])
- **cli:** implement markspec hook [...files] for pre-commit use ([6246855])
- **lsp:** workspace rename for display IDs ([1659983])
- **lsp:** workspace symbol search ([0233bbd])
- **lsp:** document symbols for outline view ([a5b9991])
- **lsp:** find-references for display IDs ([17ea64b])
- **lsp:** go-to-definition for display IDs ([fce0576])
- **lsp:** hover support for display IDs ([561a6fb])
- **lsp:** completion for Type: attribute values ([f38849e])
- **core:** MSL-A050 — validate enum-typed core attributes (Origin)
  ([5120487])
- **cli:** implement markspec next-id <type> <paths...> ([0a6fe73])
- **core:** MSL-P010 — entry title is empty after trimming (spec §4.2)
  ([5503de4])
- **core:** MSL-A040 — profile must not redefine reserved core keys/types
  ([175759a])
- **core:** MSL-A011 — citation attribute used CSV form (spec §2.3.2)
  ([684a595])
- **core:** MSL-A012 — empty repeatable attribute value list (spec §1.8)
  ([552cf9b])
- **core:** MSL-M061 — Requirement entry without modal keyword (info)
  ([325a5fc])
- **core:** MSL-M060 — uppercase modal keyword warning (spec §3.4.1)
  ([c459f55])
- **core:** MSL-A013 — single-cardinality attribute used more than once
  ([167d2fe])
- **core:** deterministic synthesized-ULID derivation (spec §3.5) ([ab00c0b])
- **core:** broaden MSL-T021 to fire at steps 5/6 (spec §1.3.2) ([152264b])
- **core:** discriminating-attribute inference (spec §1.3.1 step 6) ([4cad7a5])
- **core:** Source: introspection (spec §1.3.1 step 3) ([274bc3a])
- **core:** blank-line collapse in body (spec §3.4.3 / §5.2) ([c29ce05])
- **core:** canonicalise trailer keys to TitleCase-Hyphenated (spec §3.3.4)
  ([459cbe2])
- **core:** canonical bullet character on entry title lines (spec §3.2)
  ([04a0aa5])
- **core:** display-ID prefix → core type inference (spec §1.3.1 step 4)
  ([af6f01d])
- **core:** MSL-C071 for caption / block-type mismatch ([4e6e974])
- **core:** full ADR-003 §Part 3 inverse list in catalog ([fcbf755])
- **core:** per-subtype attribute exclusions in CORE_TYPE_HIERARCHY ([88e848f])
- **core:** body block exclusions (MSL-B040-B043) ([701347f])
- **core:** MSL-A050 for non-http(s) Reference-url values ([a727f60])
- **core:** MSL-R085 for References targeting a non-Reference entry ([3fa79d1])
- **core:** MSL-I006 for Reference-shape display-ID slug grammar ([661afb0])
- **core:** URI scheme → core type inference (ADR-003 §Part 6) ([528f6c9])
- **core:** MSL-R081 / MSL-R082 for retired and DRAFT link targets ([b8aa8ee])
- **core:** MSL-R084 for Supersedes crossing the Authored↔Reference boundary
  ([05eb671])
- **core:** cross-file trace target-type compatibility with MSL-R083 ([49059f9])
- **core:** per-type attribute compatibility check with MSL-T022 ([4309224])
- **core:** caption-adjacency validation with MSL-C070 ([84c68b3])
- **core:** parse $Identifier entity refs in entry body prose ([8c590ce])
- **core:** lowercase EARS keywords mid-sentence per spec §3.4.1 ([9ad54e9])
- **core:** lowercase RFC 2119 modal keywords in body prose ([684434c])
- **core:** MSL-T021 late-stage Type inference from display-ID shape ([5e2faa9])
- **core:** MSL-T023 for profile-shaped Type: in core-only mode ([75cc7ab])
- **core:** reject generated-origin attributes in source with MSL-A030
  ([15acf22])
- **core:** canonical trailer ordering follows spec §3.3.2 six-group rule
  ([b783c39])
- **core:** recognize 16-type core taxonomy in Type: validation ([0453858])
- **mcp:** teach agents discovery via server instructions and tool annotations
  ([ca57148])
- **mcp:** register MCP server in VS Code extension alongside LSP ([7965397]),
  closes [#268]

### Bug Fixes

- **core:** export source helpers for formatter, fix attribute regex edge cases
  ([bd7c1f9]), closes [#367], #378. Part of #366.
- **lsp:** serialize file parse, fix URI encoding, add close/open handlers
  ([c55f871]), closes [#368], [#369], [#372], #373. Part of #366.
- **core:** remove duplicate Q302 term; fix profile barrel exports ([c010f0c]),
  closes [#377], #379. Part of #366.
- **core:** SerializedEntry type, all edges in streaming, hyphen-aware scope
  filter ([c5e124c]), closes [#370], [#371], #376. Part of #366.
- **mcp:** forceRefresh always recompiles, async handler errors logged
  ([428673d]), closes [#374], #375. Part of #366.
- **mcp:** add SHA256 content-hash gate to project staleness check ([c1494dd])
- **core:** surface caption-conventions config errors; correct ADR-014; pin Path
  A invariants ([a2cdd14])
- **core:** track multi-line $$ math blocks; name C071 Listing/Feature ambiguity
  ([461337a])
- **core:** MSL-T021 over-fire + MSL-B043 message/code mismatch ([c3b8a6e])
- **repo:** teach git-std bump about non-root version files ([0f629ce])

[0.5.0]: https://github.com/driftsys/markspec/compare/v0.4.0...v0.5.0
[1bd8ae2]: https://github.com/driftsys/markspec/commit/1bd8ae2
[ecd65af]: https://github.com/driftsys/markspec/commit/ecd65af
[6868191]: https://github.com/driftsys/markspec/commit/6868191
[22a9aaf]: https://github.com/driftsys/markspec/commit/22a9aaf
[f7ac9b4]: https://github.com/driftsys/markspec/commit/f7ac9b4
[b7cbe30]: https://github.com/driftsys/markspec/commit/b7cbe30
[3322cb6]: https://github.com/driftsys/markspec/commit/3322cb6
[53a4747]: https://github.com/driftsys/markspec/commit/53a4747
[1b26768]: https://github.com/driftsys/markspec/commit/1b26768
[9179d31]: https://github.com/driftsys/markspec/commit/9179d31
[87e2197]: https://github.com/driftsys/markspec/commit/87e2197
[fd19103]: https://github.com/driftsys/markspec/commit/fd19103
[7195338]: https://github.com/driftsys/markspec/commit/7195338
[d48d65e]: https://github.com/driftsys/markspec/commit/d48d65e
[cf893f0]: https://github.com/driftsys/markspec/commit/cf893f0
[9cd2c9e]: https://github.com/driftsys/markspec/commit/9cd2c9e
[1202d94]: https://github.com/driftsys/markspec/commit/1202d94
[#352]: https://github.com/driftsys/markspec/issues/352
[4344a51]: https://github.com/driftsys/markspec/commit/4344a51
[2f2c1eb]: https://github.com/driftsys/markspec/commit/2f2c1eb
[5d13903]: https://github.com/driftsys/markspec/commit/5d13903
[c094644]: https://github.com/driftsys/markspec/commit/c094644
[b95b605]: https://github.com/driftsys/markspec/commit/b95b605
[d986786]: https://github.com/driftsys/markspec/commit/d986786
[d3f20be]: https://github.com/driftsys/markspec/commit/d3f20be
[#390]: https://github.com/driftsys/markspec/issues/390
[f090255]: https://github.com/driftsys/markspec/commit/f090255
[#365]: https://github.com/driftsys/markspec/issues/365
[8f076ce]: https://github.com/driftsys/markspec/commit/8f076ce
[#364]: https://github.com/driftsys/markspec/issues/364
[b97779a]: https://github.com/driftsys/markspec/commit/b97779a
[#362]: https://github.com/driftsys/markspec/issues/362
[42cb5c9]: https://github.com/driftsys/markspec/commit/42cb5c9
[#363]: https://github.com/driftsys/markspec/issues/363
[b5a09a9]: https://github.com/driftsys/markspec/commit/b5a09a9
[4b679e9]: https://github.com/driftsys/markspec/commit/4b679e9
[#359]: https://github.com/driftsys/markspec/issues/359
[6b05f8c]: https://github.com/driftsys/markspec/commit/6b05f8c
[0249d49]: https://github.com/driftsys/markspec/commit/0249d49
[#357]: https://github.com/driftsys/markspec/issues/357
[5b46d74]: https://github.com/driftsys/markspec/commit/5b46d74
[#356]: https://github.com/driftsys/markspec/issues/356
[a095e5a]: https://github.com/driftsys/markspec/commit/a095e5a
[#354]: https://github.com/driftsys/markspec/issues/354
[4b5dac5]: https://github.com/driftsys/markspec/commit/4b5dac5
[#353]: https://github.com/driftsys/markspec/issues/353
[3501b1c]: https://github.com/driftsys/markspec/commit/3501b1c
[#351]: https://github.com/driftsys/markspec/issues/351
[a69448f]: https://github.com/driftsys/markspec/commit/a69448f
[6c5042e]: https://github.com/driftsys/markspec/commit/6c5042e
[f54e844]: https://github.com/driftsys/markspec/commit/f54e844
[ebb74d5]: https://github.com/driftsys/markspec/commit/ebb74d5
[71da900]: https://github.com/driftsys/markspec/commit/71da900
[7b4f35b]: https://github.com/driftsys/markspec/commit/7b4f35b
[5baac00]: https://github.com/driftsys/markspec/commit/5baac00
[9125a00]: https://github.com/driftsys/markspec/commit/9125a00
[9fce224]: https://github.com/driftsys/markspec/commit/9fce224
[8c6872d]: https://github.com/driftsys/markspec/commit/8c6872d
[5255341]: https://github.com/driftsys/markspec/commit/5255341
[5124ef5]: https://github.com/driftsys/markspec/commit/5124ef5
[77f2c49]: https://github.com/driftsys/markspec/commit/77f2c49
[957a53c]: https://github.com/driftsys/markspec/commit/957a53c
[98e591c]: https://github.com/driftsys/markspec/commit/98e591c
[37d98fb]: https://github.com/driftsys/markspec/commit/37d98fb
[eaa1dd1]: https://github.com/driftsys/markspec/commit/eaa1dd1
[47f8008]: https://github.com/driftsys/markspec/commit/47f8008
[26a5110]: https://github.com/driftsys/markspec/commit/26a5110
[a025ada]: https://github.com/driftsys/markspec/commit/a025ada
[9d8ad2f]: https://github.com/driftsys/markspec/commit/9d8ad2f
[6246855]: https://github.com/driftsys/markspec/commit/6246855
[1659983]: https://github.com/driftsys/markspec/commit/1659983
[0233bbd]: https://github.com/driftsys/markspec/commit/0233bbd
[a5b9991]: https://github.com/driftsys/markspec/commit/a5b9991
[17ea64b]: https://github.com/driftsys/markspec/commit/17ea64b
[fce0576]: https://github.com/driftsys/markspec/commit/fce0576
[561a6fb]: https://github.com/driftsys/markspec/commit/561a6fb
[f38849e]: https://github.com/driftsys/markspec/commit/f38849e
[5120487]: https://github.com/driftsys/markspec/commit/5120487
[0a6fe73]: https://github.com/driftsys/markspec/commit/0a6fe73
[5503de4]: https://github.com/driftsys/markspec/commit/5503de4
[175759a]: https://github.com/driftsys/markspec/commit/175759a
[684a595]: https://github.com/driftsys/markspec/commit/684a595
[552cf9b]: https://github.com/driftsys/markspec/commit/552cf9b
[325a5fc]: https://github.com/driftsys/markspec/commit/325a5fc
[c459f55]: https://github.com/driftsys/markspec/commit/c459f55
[167d2fe]: https://github.com/driftsys/markspec/commit/167d2fe
[ab00c0b]: https://github.com/driftsys/markspec/commit/ab00c0b
[152264b]: https://github.com/driftsys/markspec/commit/152264b
[4cad7a5]: https://github.com/driftsys/markspec/commit/4cad7a5
[274bc3a]: https://github.com/driftsys/markspec/commit/274bc3a
[c29ce05]: https://github.com/driftsys/markspec/commit/c29ce05
[459cbe2]: https://github.com/driftsys/markspec/commit/459cbe2
[04a0aa5]: https://github.com/driftsys/markspec/commit/04a0aa5
[af6f01d]: https://github.com/driftsys/markspec/commit/af6f01d
[4e6e974]: https://github.com/driftsys/markspec/commit/4e6e974
[fcbf755]: https://github.com/driftsys/markspec/commit/fcbf755
[88e848f]: https://github.com/driftsys/markspec/commit/88e848f
[701347f]: https://github.com/driftsys/markspec/commit/701347f
[a727f60]: https://github.com/driftsys/markspec/commit/a727f60
[3fa79d1]: https://github.com/driftsys/markspec/commit/3fa79d1
[661afb0]: https://github.com/driftsys/markspec/commit/661afb0
[528f6c9]: https://github.com/driftsys/markspec/commit/528f6c9
[b8aa8ee]: https://github.com/driftsys/markspec/commit/b8aa8ee
[05eb671]: https://github.com/driftsys/markspec/commit/05eb671
[49059f9]: https://github.com/driftsys/markspec/commit/49059f9
[4309224]: https://github.com/driftsys/markspec/commit/4309224
[84c68b3]: https://github.com/driftsys/markspec/commit/84c68b3
[8c590ce]: https://github.com/driftsys/markspec/commit/8c590ce
[9ad54e9]: https://github.com/driftsys/markspec/commit/9ad54e9
[684434c]: https://github.com/driftsys/markspec/commit/684434c
[5e2faa9]: https://github.com/driftsys/markspec/commit/5e2faa9
[75cc7ab]: https://github.com/driftsys/markspec/commit/75cc7ab
[15acf22]: https://github.com/driftsys/markspec/commit/15acf22
[b783c39]: https://github.com/driftsys/markspec/commit/b783c39
[0453858]: https://github.com/driftsys/markspec/commit/0453858
[ca57148]: https://github.com/driftsys/markspec/commit/ca57148
[7965397]: https://github.com/driftsys/markspec/commit/7965397
[#268]: https://github.com/driftsys/markspec/issues/268
[bd7c1f9]: https://github.com/driftsys/markspec/commit/bd7c1f9
[#367]: https://github.com/driftsys/markspec/issues/367
[c55f871]: https://github.com/driftsys/markspec/commit/c55f871
[#368]: https://github.com/driftsys/markspec/issues/368
[#369]: https://github.com/driftsys/markspec/issues/369
[#372]: https://github.com/driftsys/markspec/issues/372
[c010f0c]: https://github.com/driftsys/markspec/commit/c010f0c
[#377]: https://github.com/driftsys/markspec/issues/377
[c5e124c]: https://github.com/driftsys/markspec/commit/c5e124c
[#370]: https://github.com/driftsys/markspec/issues/370
[#371]: https://github.com/driftsys/markspec/issues/371
[428673d]: https://github.com/driftsys/markspec/commit/428673d
[#374]: https://github.com/driftsys/markspec/issues/374
[c1494dd]: https://github.com/driftsys/markspec/commit/c1494dd
[a2cdd14]: https://github.com/driftsys/markspec/commit/a2cdd14
[461337a]: https://github.com/driftsys/markspec/commit/461337a
[c3b8a6e]: https://github.com/driftsys/markspec/commit/c3b8a6e
[0f629ce]: https://github.com/driftsys/markspec/commit/0f629ce

## [0.4.0] (2026-05-11)

### Documentation

- **docs:** document markspec mcp subcommand and client setup ([da48d1f])
- **docs:** add v1 MCP server implementation plan ([423117f])
- **spec:** document MCP client compatibility for Claude/Copilot/OpenCode
  ([aa081a7])
- **spec:** redesign v1 MCP server around resources and Markdown content
  ([6051097])
- **spec:** add v1 MCP server design (read-only tools, mtime cache) ([937daa4])
- **repo:** complete attribute-block syntax migration across docs and tests
  ([13d116d])
- **book:** update renderChapterHtml JSDoc for new hue-class output ([c896452])
- **docs:** regenerate full changelog via git-std ([f6aa687])

### Features

- **mcp:** wire markspec mcp subcommand to mcp/server.ts ([0249872])
- **mcp:** bootstrap MCP server over stdio with resource notifications
  ([4addd3b])
- **mcp:** register tools/list and tools/call dispatch ([abef2d5])
- **mcp:** add markspec_refresh tool ([f09718e])
- **mcp:** add validate tool with Markdown diagnostics report ([0c172ee])
- **mcp:** add entry_context tool with chain-walk renderer ([3c9199e])
- **mcp:** add entry_search tool with ranking and Markdown render ([b4a7878])
- **mcp:** register resources/list and resources/read handlers ([8b13a61])
- **mcp:** render markspec://entries index as Markdown ([1551fdd])
- **mcp:** render markspec://entry/{id} as Markdown ([6bf8978])
- **mcp:** render markspec://profile as Markdown distillation ([92c3aab])
- **mcp:** add project context with compile cache and mtime invalidation
  ([1c02324])
- **mcp:** add MCP SDK dependency and markspec:// URI helpers ([5e8c4a2])
- **core:** switch attribute block syntax to indented code block ([7c92a7d])
- **book:** wire profile-driven entry colors and add merge integration tests
  ([a675081]), closes [#260], #261.

Relocates resolveEntryColor from
  render/typst/colors.ts into core/profile/colors.ts so both rendering layers
  (Typst PDF and HTML book) can call it through the library boundary defined in
  AGENTS.md. The render-side file becomes obsolete and is removed; its tests
  move to core/profile/colors_test.ts where they remain the canonical resolver
  coverage.

BuildBookOptions and RenderChapterOptions gain an optional profile
  field; the book CLI threads bookChain.effective into both compile and
  buildBook. _entryToHtml drops the V-model prefix heuristic (_entryCategory)
  and emits class="req-block hue-<name>" for identified entries with a resolved
  color, or class="req-block uncolored" for referenced-shape entries. The
  matching .hue-<name> and .uncolored CSS rules were already shipped with PR
  #257; the book pipeline now opts in.

Adds three integration tests (issue
  #260) covering parseManifest -> mergeChain -> resolveEntryColor end-to-end:
  declared hue resolves correctly, type-without-color falls back to blue, and a
  referenced-shape type with color authored stays uncolored at render time
  despite the manifest emitting MSL-PROFILE-COLOR-001.

Existing e2e book tests
  are updated to assert the new class-based output. The 'data-entry-type=spec
  for ARC entries' test is repurposed as a regression check that the prefix
  heuristic is gone.

### Bug Fixes

- **mcp:** render entry and diagnostic locations relative to projectRoot
  ([4452666])
- **mcp:** resolve concurrent-compile race and stuck-error state in project
  cache ([057d2cf])

[0.4.0]: https://github.com/driftsys/markspec/compare/v0.3.0...v0.4.0
[da48d1f]: https://github.com/driftsys/markspec/commit/da48d1f
[423117f]: https://github.com/driftsys/markspec/commit/423117f
[aa081a7]: https://github.com/driftsys/markspec/commit/aa081a7
[6051097]: https://github.com/driftsys/markspec/commit/6051097
[937daa4]: https://github.com/driftsys/markspec/commit/937daa4
[13d116d]: https://github.com/driftsys/markspec/commit/13d116d
[c896452]: https://github.com/driftsys/markspec/commit/c896452
[f6aa687]: https://github.com/driftsys/markspec/commit/f6aa687
[0249872]: https://github.com/driftsys/markspec/commit/0249872
[4addd3b]: https://github.com/driftsys/markspec/commit/4addd3b
[abef2d5]: https://github.com/driftsys/markspec/commit/abef2d5
[f09718e]: https://github.com/driftsys/markspec/commit/f09718e
[0c172ee]: https://github.com/driftsys/markspec/commit/0c172ee
[3c9199e]: https://github.com/driftsys/markspec/commit/3c9199e
[b4a7878]: https://github.com/driftsys/markspec/commit/b4a7878
[8b13a61]: https://github.com/driftsys/markspec/commit/8b13a61
[1551fdd]: https://github.com/driftsys/markspec/commit/1551fdd
[6bf8978]: https://github.com/driftsys/markspec/commit/6bf8978
[92c3aab]: https://github.com/driftsys/markspec/commit/92c3aab
[1c02324]: https://github.com/driftsys/markspec/commit/1c02324
[5e8c4a2]: https://github.com/driftsys/markspec/commit/5e8c4a2
[7c92a7d]: https://github.com/driftsys/markspec/commit/7c92a7d
[a675081]: https://github.com/driftsys/markspec/commit/a675081
[#260]: https://github.com/driftsys/markspec/issues/260
[4452666]: https://github.com/driftsys/markspec/commit/4452666
[057d2cf]: https://github.com/driftsys/markspec/commit/057d2cf

## [0.3.0] (2026-05-10)

### Features

- **spec:** assign colors to aspice-swe-mini types ([7f6e361])
- **spec:** default profile ships seven semantic color roles ([989c4bf])
- **cli:** thread active profile into render pipeline ([7b68c0c])
- **render:** resolve entry color via profile in Typst template ([59ef77f])
- **render:** replace req-block type: with color: parameter ([178f935])
- **render:** add profile-driven entry color resolver ([843a80d])
- **core:** merge profile.colors and validate per-type color refs ([faacd6b])
- **core:** parse profile.colors and per-type color in manifest ([048fd85])
- **core:** add color fields to profile model types ([3ab4508])
- **lsp:** wire vscode LSP status bar item and showOutput command ([3152866])
- **lsp:** vscode status bar item module showing LSP health ([6e152e9])
- **lsp:** emit markspec/indexed notification after initial diagnostics pass
  ([7a1c177])
- **lsp:** wire debug log into server lifecycle and uncaught error handlers
  ([f68ed59])
- **lsp:** MARKSPEC_LSP_DEBUG_LOG env-var-gated lifecycle logging ([2bb2686])
- **lsp:** add markspec.trace.debugLog setting to vscode extension ([e915afb])
- **core:** MSL-T013 tiered link-target severity (draft/retired) ([3501754])
- **core:** add deprecated attribute, remove status, add MSL-D002 transitional
  diagnostic ([588e663])
- **cli:** add profile new, publish, and add commands ([80d9b96])
- **core:** addProfileSpecifier for .markspec.yaml mutation ([6bbbb4c])
- **core:** npm specifier resolver with XDG cache ([edb7f83])
- **core:** XDG cache directory helper for profile storage ([1ffd424])
- **core:** parse npm: specifiers in .markspec.yaml ([886be4e])
- **core:** add npm variant to ProfileSpecifier type ([c507688])
- **lsp:** wire markspec lsp subcommand, add VSCode extension and editor
  integration guide ([18b7a34])
- **lsp:** implement LSP server with diagnostics and completions ([#55]-[#59])
  ([df53543])
- **core:** generated inverses + profile show + doctor (Phases 8 & 9)
  ([12708ec])
- **core:** synthesize id-list attribute for trace rule link names ([ac2984c])
- **core:** wire Stage 4 traceability + Stage 2.5 normalization into pipeline
  ([389a521])
- **core:** traceability stage — required, cardinality, target match
  ([7748229])
- **core:** target matcher evaluation for trace rules ([a8dc165])
- **core:** effective trace rules helper ([3b37cfa])
- **core:** normalize profile-declared list-attribute values (CSV split)
  ([aa3358e])
- **core:** wire Stage 3 typed attributes into pipeline ([33ba6e6])
- **core:** path / list / citation value-type validators ([aa26297])
- **core:** ID/URI value-type validators (id, id-list, uri, url, external-id)
  ([7892121])
- **core:** simple value-type validators (text, integer, boolean, date, enum)
  ([87492f9])
- **core:** attribute structural checks (required, cardinality, unknown)
  ([fe1d972])
- **core:** effective attribute scope helper ([a53d16a])
- **cli:** use runPipeline in validate command ([781ccb4])
- **core:** validator pipeline runner (Stages 1 + 2) ([707eb1c])
- **core:** classification stage with pattern enforcement ([fab85d1])
- **core:** classify single entry against profile types ([512bb3a])
- **core:** display-ID pattern compiler ([9cc8e83])
- **core:** export git specifier resolver + cache API ([0860e19])
- **core:** route git specifiers through resolveGitSpecifier ([34e6789])
- **core:** gitignore cache dir on first fetch ([b9b9d18])
- **core:** resolveGitSpecifier clones on cache miss ([0b7bb2d])
- **core:** resolveGitSpecifier scaffold with cache-hit path ([f0467e0])
- **core:** RunGit abstraction + Deno.Command default ([8d6b39a])
- **core:** git-cache key + path derivation ([10b29f8])
- **core:** wire merge into loadChain + e2e coverage ([c190b0a])
- **core:** traceability target subset rule + rule-level tightening ([c209486])
- **core:** type-level merge tightening (pattern + enforcement) ([8256840])
- **core:** attribute tightening (cardinality, enum, required) ([89d5cb7])
- **core:** additive merge rules (union lists, types, attributes) ([bed51cc])
- **core:** mergeChain scaffold — single-tier identity merge ([c600d98])
- **core:** walk extends: chain with cycle + depth detection ([184e5bc])
- **core:** EffectiveProfile + provenance types ([d138179])
- **cli:** load active profile in profile-aware commands ([b6d43d1])
- **core:** export profile loader from public barrel ([26b7ae5])
- **core:** loadProfileForCommand orchestrator ([c96d028])
- **core:** single-profile chain loader ([2f830ac])
- **core:** local profile specifier resolver ([d852272])
- **core:** .markspec.yaml parse + schema validation ([1e09411])
- **core:** .markspec.yaml discovery ([7d753e1])
- **core:** LoadedProfile and ProfileChain runtime types ([31ec592])
- **core:** reject unknown keys on attribute, inverse, and trace-rule mappings
  ([5a05b2f])
- **core:** reject empty inverse name or category ([b5a013c])
- **core:** reject whitespace-only required string fields ([3ab0e08])
- **core:** reject empty enum values list ([7ae074a])
- **core:** profile module barrel ([cab5ce0])
- **core:** parse inverse declarations on link attributes ([5e9e61c])
- **core:** parse extends specifier (local + git) ([d037767])
- **core:** parse documents scope ([7c5a334])
- **core:** parse profile.types map ([b89b6e5])
- **core:** parse traceability rules in identified scope ([cc1fff0])
- **core:** parse identified/referenced shape scopes ([607daf0])
- **core:** parse universal scope (required, attributes, labels) ([d50140a])
- **core:** validate 'profile' section key whitelist ([f1edf45])
- **core:** reject unknown top-level manifest keys ([9461ff6])
- **core:** manifest parser — minimal happy path ([e0aaaee])
- **core:** profile data model types ([ba7bc47])

### Refactoring

- **lsp:** extract vscode serverOptions resolver into testable module
  ([5a02131])
- **core:** rename Entry.attributes to rawAttributes ([c77b741])
- **core:** make CompileResult.documents required ([64b6748])
- **core:** make Entry.typedAttributes required ([dd4cbb4])
- **core:** update formatter front-matter order for retirement model (status →
  deprecated) ([df43f76])
- **core:** cross-platform path in profile loader ([35b88af])
- **core:** remove duplicate EntryShape declaration ([c745a7c])
- **core:** collapse four-family entry model to two shapes ([1a9f7b8])
- **cli:** remove markspec migrate (no backward compat needed) ([44e688d])

### Documentation

- **docs:** correct default-profile role-to-hue table in typography spec
  ([5112353])
- **docs:** describe profile-driven entry colors in typography spec ([51267d7])
- **docs:** add profile-driven entry colors implementation plan ([3ebfff8])
- **docs:** add profile-driven entry colors design spec ([46340fe])
- **docs:** document VS Code dev-mode LSP workflow ([56c8d9d])
- **docs:** switch jsonc fence to json5 so deno fmt and dprint both accept it
  ([f9e29e0])
- **docs:** drop trailing commas in spec jsonc example to satisfy deno fmt
  ([b31a185])
- **docs:** land LSP install/spawn spec and plan ([a6048a6])
- **docs:** add entry model type-safety cleanup design spec ([85f113b])
- **docs:** add local default profile for strawman testing ([f78bbfe])
- **repo:** fix stale build commands, layout gaps, and CI flags in AGENTS.md
  ([7e2e5d1])
- **docs:** fix stale terminology, add draft banners, and write user guide pages
  ([2bb28c6])
- **spec:** ADR-008 profile system v1 Phase 7 implementation plan ([cbd6a62])
- **spec:** ADR-008 profile system v1 Phase 6 implementation plan ([6df9fde])
- **spec:** ADR-008 profile system v1 Phase 5 implementation plan ([1a2a99a])
- **spec:** ADR-008 profile system v1 Phase 4 implementation plan ([8b1a769])
- **core:** document cycle-detection symlink caveat and scope-layering TODO
  ([23e1a3f])
- **spec:** ADR-008 profile system v1 Phase 3 implementation plan ([ac0f8ad])
- **spec:** ADR-008 profile system v1 Phase 2 implementation plan ([3ab6e1a])
- **spec:** ADR-008 profile system v1 implementation plan ([651773c])
- **spec:** ADR-008 profile system v1 implementation design ([ee94acf])
- **docs:** make type optional (inferred), drop migrate, self-contain specs
  ([74f0354])
- **docs:** status notes on spec docs + cheatsheet identity fixes ([9c1d4d9])
- **docs:** align README, AGENTS, examples to two-shape entry model ([b5763f6])
- **docs:** ADR-009 core/profile boundary + ADR-010/011 follow-ups ([2929ebb])
- **docs:** ADR-008 profile system + retirement model rewrite ([271141e])

### Bug Fixes

- **repo:** rewrite generated CSS entry-block rules around the seven-hue palette
  ([fb65923])
- **render:** guard PaletteHue cast in resolveEntryColor against unvalidated
  input ([a509f03])
- **core:** validate per-type colors only after full chain merge ([6445918])
- **render:** drop entry-category from Typst document import preamble
  ([fe1af02])
- **ci:** pin deno --config when bundling binary in package-vsix job ([13575d6])
- **ci:** use sha256sum on linux/windows, fall back to shasum on macos
  ([c456661])
- **ci:** use bash shell on windows runners in release build matrix ([1cc1b31])
- **ci:** release binaries embed tree-sitter grammars and Typst plugin
  ([d2fb33b])
- **repo:** make just compile work with bundled WASM grammars and Typst plugin
  ([2bb434a])
- **lsp:** bind stdio transport explicitly and accept --stdio on lsp subcommand
  ([855862c])
- **ci:** use git init -b main for portability across git versions ([3a4160e])
- **core:** suppress MSL-R010 for profile-declared attributes ([5c2c7a2])
- **core:** exempt Type classification trailer from MSL-R010 ([5cdf13c])
- **core:** accept file:// in specifier error messages + tests ([ef3bed8])
- **render:** resolve relative image paths against source doc ([ad78f24])

[0.3.0]: https://github.com/driftsys/markspec/compare/v0.2.1...v0.3.0
[7f6e361]: https://github.com/driftsys/markspec/commit/7f6e361
[989c4bf]: https://github.com/driftsys/markspec/commit/989c4bf
[7b68c0c]: https://github.com/driftsys/markspec/commit/7b68c0c
[59ef77f]: https://github.com/driftsys/markspec/commit/59ef77f
[178f935]: https://github.com/driftsys/markspec/commit/178f935
[843a80d]: https://github.com/driftsys/markspec/commit/843a80d
[faacd6b]: https://github.com/driftsys/markspec/commit/faacd6b
[048fd85]: https://github.com/driftsys/markspec/commit/048fd85
[3ab4508]: https://github.com/driftsys/markspec/commit/3ab4508
[3152866]: https://github.com/driftsys/markspec/commit/3152866
[6e152e9]: https://github.com/driftsys/markspec/commit/6e152e9
[7a1c177]: https://github.com/driftsys/markspec/commit/7a1c177
[f68ed59]: https://github.com/driftsys/markspec/commit/f68ed59
[2bb2686]: https://github.com/driftsys/markspec/commit/2bb2686
[e915afb]: https://github.com/driftsys/markspec/commit/e915afb
[3501754]: https://github.com/driftsys/markspec/commit/3501754
[588e663]: https://github.com/driftsys/markspec/commit/588e663
[80d9b96]: https://github.com/driftsys/markspec/commit/80d9b96
[6bbbb4c]: https://github.com/driftsys/markspec/commit/6bbbb4c
[edb7f83]: https://github.com/driftsys/markspec/commit/edb7f83
[1ffd424]: https://github.com/driftsys/markspec/commit/1ffd424
[886be4e]: https://github.com/driftsys/markspec/commit/886be4e
[c507688]: https://github.com/driftsys/markspec/commit/c507688
[18b7a34]: https://github.com/driftsys/markspec/commit/18b7a34
[df53543]: https://github.com/driftsys/markspec/commit/df53543
[#55]: https://github.com/driftsys/markspec/issues/55
[#59]: https://github.com/driftsys/markspec/issues/59
[12708ec]: https://github.com/driftsys/markspec/commit/12708ec
[ac2984c]: https://github.com/driftsys/markspec/commit/ac2984c
[389a521]: https://github.com/driftsys/markspec/commit/389a521
[7748229]: https://github.com/driftsys/markspec/commit/7748229
[a8dc165]: https://github.com/driftsys/markspec/commit/a8dc165
[3b37cfa]: https://github.com/driftsys/markspec/commit/3b37cfa
[aa3358e]: https://github.com/driftsys/markspec/commit/aa3358e
[33ba6e6]: https://github.com/driftsys/markspec/commit/33ba6e6
[aa26297]: https://github.com/driftsys/markspec/commit/aa26297
[7892121]: https://github.com/driftsys/markspec/commit/7892121
[87492f9]: https://github.com/driftsys/markspec/commit/87492f9
[fe1d972]: https://github.com/driftsys/markspec/commit/fe1d972
[a53d16a]: https://github.com/driftsys/markspec/commit/a53d16a
[781ccb4]: https://github.com/driftsys/markspec/commit/781ccb4
[707eb1c]: https://github.com/driftsys/markspec/commit/707eb1c
[fab85d1]: https://github.com/driftsys/markspec/commit/fab85d1
[512bb3a]: https://github.com/driftsys/markspec/commit/512bb3a
[9cc8e83]: https://github.com/driftsys/markspec/commit/9cc8e83
[0860e19]: https://github.com/driftsys/markspec/commit/0860e19
[34e6789]: https://github.com/driftsys/markspec/commit/34e6789
[b9b9d18]: https://github.com/driftsys/markspec/commit/b9b9d18
[0b7bb2d]: https://github.com/driftsys/markspec/commit/0b7bb2d
[f0467e0]: https://github.com/driftsys/markspec/commit/f0467e0
[8d6b39a]: https://github.com/driftsys/markspec/commit/8d6b39a
[10b29f8]: https://github.com/driftsys/markspec/commit/10b29f8
[c190b0a]: https://github.com/driftsys/markspec/commit/c190b0a
[c209486]: https://github.com/driftsys/markspec/commit/c209486
[8256840]: https://github.com/driftsys/markspec/commit/8256840
[89d5cb7]: https://github.com/driftsys/markspec/commit/89d5cb7
[bed51cc]: https://github.com/driftsys/markspec/commit/bed51cc
[c600d98]: https://github.com/driftsys/markspec/commit/c600d98
[184e5bc]: https://github.com/driftsys/markspec/commit/184e5bc
[d138179]: https://github.com/driftsys/markspec/commit/d138179
[b6d43d1]: https://github.com/driftsys/markspec/commit/b6d43d1
[26b7ae5]: https://github.com/driftsys/markspec/commit/26b7ae5
[c96d028]: https://github.com/driftsys/markspec/commit/c96d028
[2f830ac]: https://github.com/driftsys/markspec/commit/2f830ac
[d852272]: https://github.com/driftsys/markspec/commit/d852272
[1e09411]: https://github.com/driftsys/markspec/commit/1e09411
[7d753e1]: https://github.com/driftsys/markspec/commit/7d753e1
[31ec592]: https://github.com/driftsys/markspec/commit/31ec592
[5a05b2f]: https://github.com/driftsys/markspec/commit/5a05b2f
[b5a013c]: https://github.com/driftsys/markspec/commit/b5a013c
[3ab0e08]: https://github.com/driftsys/markspec/commit/3ab0e08
[7ae074a]: https://github.com/driftsys/markspec/commit/7ae074a
[cab5ce0]: https://github.com/driftsys/markspec/commit/cab5ce0
[5e9e61c]: https://github.com/driftsys/markspec/commit/5e9e61c
[d037767]: https://github.com/driftsys/markspec/commit/d037767
[7c5a334]: https://github.com/driftsys/markspec/commit/7c5a334
[b89b6e5]: https://github.com/driftsys/markspec/commit/b89b6e5
[cc1fff0]: https://github.com/driftsys/markspec/commit/cc1fff0
[607daf0]: https://github.com/driftsys/markspec/commit/607daf0
[d50140a]: https://github.com/driftsys/markspec/commit/d50140a
[f1edf45]: https://github.com/driftsys/markspec/commit/f1edf45
[9461ff6]: https://github.com/driftsys/markspec/commit/9461ff6
[e0aaaee]: https://github.com/driftsys/markspec/commit/e0aaaee
[ba7bc47]: https://github.com/driftsys/markspec/commit/ba7bc47
[5a02131]: https://github.com/driftsys/markspec/commit/5a02131
[c77b741]: https://github.com/driftsys/markspec/commit/c77b741
[64b6748]: https://github.com/driftsys/markspec/commit/64b6748
[dd4cbb4]: https://github.com/driftsys/markspec/commit/dd4cbb4
[df43f76]: https://github.com/driftsys/markspec/commit/df43f76
[35b88af]: https://github.com/driftsys/markspec/commit/35b88af
[c745a7c]: https://github.com/driftsys/markspec/commit/c745a7c
[1a9f7b8]: https://github.com/driftsys/markspec/commit/1a9f7b8
[44e688d]: https://github.com/driftsys/markspec/commit/44e688d
[5112353]: https://github.com/driftsys/markspec/commit/5112353
[51267d7]: https://github.com/driftsys/markspec/commit/51267d7
[3ebfff8]: https://github.com/driftsys/markspec/commit/3ebfff8
[46340fe]: https://github.com/driftsys/markspec/commit/46340fe
[56c8d9d]: https://github.com/driftsys/markspec/commit/56c8d9d
[f9e29e0]: https://github.com/driftsys/markspec/commit/f9e29e0
[b31a185]: https://github.com/driftsys/markspec/commit/b31a185
[a6048a6]: https://github.com/driftsys/markspec/commit/a6048a6
[85f113b]: https://github.com/driftsys/markspec/commit/85f113b
[f78bbfe]: https://github.com/driftsys/markspec/commit/f78bbfe
[7e2e5d1]: https://github.com/driftsys/markspec/commit/7e2e5d1
[2bb28c6]: https://github.com/driftsys/markspec/commit/2bb28c6
[cbd6a62]: https://github.com/driftsys/markspec/commit/cbd6a62
[6df9fde]: https://github.com/driftsys/markspec/commit/6df9fde
[1a2a99a]: https://github.com/driftsys/markspec/commit/1a2a99a
[8b1a769]: https://github.com/driftsys/markspec/commit/8b1a769
[23e1a3f]: https://github.com/driftsys/markspec/commit/23e1a3f
[ac0f8ad]: https://github.com/driftsys/markspec/commit/ac0f8ad
[3ab6e1a]: https://github.com/driftsys/markspec/commit/3ab6e1a
[651773c]: https://github.com/driftsys/markspec/commit/651773c
[ee94acf]: https://github.com/driftsys/markspec/commit/ee94acf
[74f0354]: https://github.com/driftsys/markspec/commit/74f0354
[9c1d4d9]: https://github.com/driftsys/markspec/commit/9c1d4d9
[b5763f6]: https://github.com/driftsys/markspec/commit/b5763f6
[2929ebb]: https://github.com/driftsys/markspec/commit/2929ebb
[271141e]: https://github.com/driftsys/markspec/commit/271141e
[fb65923]: https://github.com/driftsys/markspec/commit/fb65923
[a509f03]: https://github.com/driftsys/markspec/commit/a509f03
[6445918]: https://github.com/driftsys/markspec/commit/6445918
[fe1af02]: https://github.com/driftsys/markspec/commit/fe1af02
[13575d6]: https://github.com/driftsys/markspec/commit/13575d6
[c456661]: https://github.com/driftsys/markspec/commit/c456661
[1cc1b31]: https://github.com/driftsys/markspec/commit/1cc1b31
[d2fb33b]: https://github.com/driftsys/markspec/commit/d2fb33b
[2bb434a]: https://github.com/driftsys/markspec/commit/2bb434a
[855862c]: https://github.com/driftsys/markspec/commit/855862c
[3a4160e]: https://github.com/driftsys/markspec/commit/3a4160e
[5c2c7a2]: https://github.com/driftsys/markspec/commit/5c2c7a2
[5cdf13c]: https://github.com/driftsys/markspec/commit/5cdf13c
[ef3bed8]: https://github.com/driftsys/markspec/commit/ef3bed8
[ad78f24]: https://github.com/driftsys/markspec/commit/ad78f24

## [0.2.1] (2026-04-18)

### Features

- **cli:** add markspec migrate — legacy Id: → Spec-id: rewrite ([c4fbc09]),
  refs [#215]
- **core:** phase 6a — end-to-end four-family fixture + citation slug fix
  ([910282d]), refs [#198]
- **core:** phase 5b — integrate front matter into parseFile and compile
  ([7d2ddff]), refs [#198]
- **core:** phase 5a — compiler extracts new traceability link kinds
  ([60a5c04]), refs [#198]
- **core:** phase 4c — front-matter canonical form ([fc232f8]), refs [#198]
- **core:** phase 4b — multi-line trailer canonicalization ([393fffc]), refs
  [#198]
- **core:** phase 4a — formatter identity assignment and canonical orders
  ([becafec]), refs [#198]
- **core:** phase 3c — family-aware traceability checks (MSL-T001..T013)
  ([2137fd8]), refs [#198]
- **core:** phase 3b — validate enum attribute values (MSL-R014) ([331e2f1]),
  refs [#198]
- **core:** phase 3a — validator rules for new identity attributes
  ([89d83c9]), refs [#198]
- **core:** phase 2b-iii — collate repeatable attributes into typed map
  ([cdfacdb]), refs [#198]
- **core:** phase 2b-ii — identity-attribute family discrimination in parser
  ([63ec936]), refs [#198]
- **core:** phase 2a — front-matter parser and additive parser changes
  ([74fd645]), refs [#198]
- **core:** add four-family entry model types and attribute catalog ([eb33cd8]),
  refs [#198]
- **core:** implement ADR-002 entry model with family discrimination ([23a38b4])
- **book:** implement markspec book build CLI command ([#182]) ([ad7b7f2]),
  closes [#182]
- **book:** implement book/ library module with SUMMARY.md parser and HTML
  renderer ([b29301d]), closes [#47]
- **render:** admonition-style entry block rendering ([ca82915]), closes [#175],
  [#177], [#178], #179.
Relates to #176.
- **render:** add requirement block styling ([#46]) ([6c0be2c])
- **repo:** commit WASM grammars via Git LFS ([4f361a7])
- **repo:** fetch grammars during bootstrap ([61aa15f])
- **render:** add mustache preprocessing ([#172]) ([2901636])
- **render:** add caption numbering ([#45]) ([#170]) ([4971997])
- **render:** add include directive processing ([#44]) ([#169]) ([98956f3])
- **core:** add grammar lockfile and auto-update workflow ([adb7c51])
- **render:** add render module with Typst PDF compilation ([#42]) ([3f3afb7])
- **core:** enable Kotlin grammar fetching via GitHub Release ([30e7767])
- **core:** display ID assignment and source file formatting ([476149a]), closes
  [#19], [#18], [#10]
- **core:** extract Verifies/Implements annotations from source doc comments
  ([#11]) ([7e2efa3])

### Bug Fixes

- **ci:** update .githooks for git-std 0.11.1 API ([02cfeea])
- **ci:** fix deno fmt line length in gen_theme.ts ([dfe26a7])
- **ci:** update deno fmt excludes and regenerate theme headers after theme/
  move ([d4b90ae])
- **ci:** pin git-std to v0.10.2 to fix broken conventional commits check
  ([72fab14])
- **ci:** exclude docs/examples/ from dprint markdown formatter ([81205af])
- **render:** fix single-element Typst array, deferred cross-ref links, label
  line wrap ([98e25bd])
- **ci:** add --allow-env --allow-ffi to test step for typst napi addon
  ([b1b1858])

### Refactoring

- **core:** phase 5c — remove dead standalone-annotation link plumbing
  ([7aa0bd1]), refs [#198]
- **core:** phase 2b-i — drop standalone Verifies/Implements annotation path
  ([0439e6b]), refs [#198]
- **docs:** consolidate ADRs and reorganize documentation structure ([9845e70])
- **docs:** restructure spec books, consolidate theme/, move cheatsheet
  ([9eab514])

### Documentation

- **docs:** migrate user-facing entry examples to four-family model ([e69036e]),
  refs [#215]
- **spec:** phase 6b — align §8.3 MSL-T table with implementation, fix ULID
  examples ([18a9fa3]), refs [#198]
- **spec:** fix stale front-matter normalization rule (ADR-007) ([5244136])
- **docs:** make MSL-D008 (non-relative image paths) an error ([5c14e70])
- **docs:** restructure diagrams by use case, add PNG support ([342c31f])
- **docs:** tighten diagram conventions (relative paths, preferred formats)
  ([2c74384])
- **spec:** align language spec with ADR-007 (front matter) ([ff3ce51])
- **docs:** add ADR-007 for document structure and front matter ([b1c7013])
- **spec:** replace warning admonition with a table in entry-block example
  ([d576f0e])
- **docs:** add universal attributes, value types, Status, properties
  ([40d312e])
- **docs:** rewrite ADR-002 and language spec for four-family model ([2770a47])
- **docs:** add Test and Element entry families to ADR-002 ([154151c])
- **docs:** mark old ADR-002 requirement authoring as superseded ([b8cf971])
- **spec:** update language.md for ADR-002 entry model ([227bf6d])
- **docs:** document entry rendering, color tokens, and reorder typography spec
  ([43e05c8])

[0.2.1]: https://github.com/driftsys/markspec/compare/v0.2.0...v0.2.1
[c4fbc09]: https://github.com/driftsys/markspec/commit/c4fbc09
[#215]: https://github.com/driftsys/markspec/issues/215
[910282d]: https://github.com/driftsys/markspec/commit/910282d
[#198]: https://github.com/driftsys/markspec/issues/198
[7d2ddff]: https://github.com/driftsys/markspec/commit/7d2ddff
[60a5c04]: https://github.com/driftsys/markspec/commit/60a5c04
[fc232f8]: https://github.com/driftsys/markspec/commit/fc232f8
[393fffc]: https://github.com/driftsys/markspec/commit/393fffc
[becafec]: https://github.com/driftsys/markspec/commit/becafec
[2137fd8]: https://github.com/driftsys/markspec/commit/2137fd8
[331e2f1]: https://github.com/driftsys/markspec/commit/331e2f1
[89d83c9]: https://github.com/driftsys/markspec/commit/89d83c9
[cdfacdb]: https://github.com/driftsys/markspec/commit/cdfacdb
[63ec936]: https://github.com/driftsys/markspec/commit/63ec936
[74fd645]: https://github.com/driftsys/markspec/commit/74fd645
[eb33cd8]: https://github.com/driftsys/markspec/commit/eb33cd8
[23a38b4]: https://github.com/driftsys/markspec/commit/23a38b4
[ad7b7f2]: https://github.com/driftsys/markspec/commit/ad7b7f2
[#182]: https://github.com/driftsys/markspec/issues/182
[b29301d]: https://github.com/driftsys/markspec/commit/b29301d
[#47]: https://github.com/driftsys/markspec/issues/47
[ca82915]: https://github.com/driftsys/markspec/commit/ca82915
[#175]: https://github.com/driftsys/markspec/issues/175
[#177]: https://github.com/driftsys/markspec/issues/177
[#178]: https://github.com/driftsys/markspec/issues/178
[6c0be2c]: https://github.com/driftsys/markspec/commit/6c0be2c
[#46]: https://github.com/driftsys/markspec/issues/46
[4f361a7]: https://github.com/driftsys/markspec/commit/4f361a7
[61aa15f]: https://github.com/driftsys/markspec/commit/61aa15f
[2901636]: https://github.com/driftsys/markspec/commit/2901636
[#172]: https://github.com/driftsys/markspec/issues/172
[4971997]: https://github.com/driftsys/markspec/commit/4971997
[#45]: https://github.com/driftsys/markspec/issues/45
[#170]: https://github.com/driftsys/markspec/issues/170
[98956f3]: https://github.com/driftsys/markspec/commit/98956f3
[#44]: https://github.com/driftsys/markspec/issues/44
[#169]: https://github.com/driftsys/markspec/issues/169
[adb7c51]: https://github.com/driftsys/markspec/commit/adb7c51
[3f3afb7]: https://github.com/driftsys/markspec/commit/3f3afb7
[#42]: https://github.com/driftsys/markspec/issues/42
[30e7767]: https://github.com/driftsys/markspec/commit/30e7767
[476149a]: https://github.com/driftsys/markspec/commit/476149a
[#19]: https://github.com/driftsys/markspec/issues/19
[#18]: https://github.com/driftsys/markspec/issues/18
[#10]: https://github.com/driftsys/markspec/issues/10
[7e2efa3]: https://github.com/driftsys/markspec/commit/7e2efa3
[#11]: https://github.com/driftsys/markspec/issues/11
[02cfeea]: https://github.com/driftsys/markspec/commit/02cfeea
[dfe26a7]: https://github.com/driftsys/markspec/commit/dfe26a7
[d4b90ae]: https://github.com/driftsys/markspec/commit/d4b90ae
[72fab14]: https://github.com/driftsys/markspec/commit/72fab14
[81205af]: https://github.com/driftsys/markspec/commit/81205af
[98e25bd]: https://github.com/driftsys/markspec/commit/98e25bd
[b1b1858]: https://github.com/driftsys/markspec/commit/b1b1858
[7aa0bd1]: https://github.com/driftsys/markspec/commit/7aa0bd1
[0439e6b]: https://github.com/driftsys/markspec/commit/0439e6b
[9845e70]: https://github.com/driftsys/markspec/commit/9845e70
[9eab514]: https://github.com/driftsys/markspec/commit/9eab514
[e69036e]: https://github.com/driftsys/markspec/commit/e69036e
[18a9fa3]: https://github.com/driftsys/markspec/commit/18a9fa3
[5244136]: https://github.com/driftsys/markspec/commit/5244136
[5c14e70]: https://github.com/driftsys/markspec/commit/5c14e70
[342c31f]: https://github.com/driftsys/markspec/commit/342c31f
[2c74384]: https://github.com/driftsys/markspec/commit/2c74384
[ff3ce51]: https://github.com/driftsys/markspec/commit/ff3ce51
[b1c7013]: https://github.com/driftsys/markspec/commit/b1c7013
[d576f0e]: https://github.com/driftsys/markspec/commit/d576f0e
[40d312e]: https://github.com/driftsys/markspec/commit/40d312e
[2770a47]: https://github.com/driftsys/markspec/commit/2770a47
[154151c]: https://github.com/driftsys/markspec/commit/154151c
[b8cf971]: https://github.com/driftsys/markspec/commit/b8cf971
[227bf6d]: https://github.com/driftsys/markspec/commit/227bf6d
[43e05c8]: https://github.com/driftsys/markspec/commit/43e05c8

## [0.2.0] (2026-03-30)

### Documentation

- **spec:** update dependency model — process, dependencies, references
  ([21ce65b])
- **spec:** replace inline JSON schemas with driftsys/schemas reference ([#137])
  ([d31af1e])
- **spec:** add traceability strategy, lock sidecar, and site-schema spec
  ([8440030])
- **spec:** add AST extensions spec, widen display ID pattern ([89e0f23])

### Bug Fixes

- **core:** debt cleanup — regex escape, version warning, help cmd ([#91],
  [#90], [#89]) ([d5b4745])
- **core:** CI grammar cache, concurrent-safe loadGrammar, validate E2E ([#149],
  [#150], [#151]) ([#153]) ([0e97943]), closes [#149], closes #150, closes #151
- **core:** validate Allocates targets and Between party count ([#110])
  ([b1df78b]), closes [#110]
- **core:** wire Verifies and Implements attribute links ([#117]) ([65347f3]),
  closes [#117]
- **core:** debt quickwins — REF_ID_RE, CLI options, exports, diagnostics,
  schema ([#111], [#112], [#113], [#118], [#119]) ([#124]) ([8177909])
- **core:** phase 1 review fixes — types, portability, data integrity ([#123])
  ([53b5397])
- **core:** format long line in validator test for CI ([71a37bd])
- **core:** format long lines for CI compatibility ([b610845])
- **core:** ULID regex accepts real 26-char ULIDs, extract shared findItemEnd
  ([253093f])
- **cli:** format main.ts for CI deno fmt compatibility ([0faa129])
- **core:** share ATTR_LINE_RE, handle file-not-found in format CLI ([ebd35d6])
- **core:** sortAttributes duplication bugs with unknown and duplicate keys
  ([83e3770])
- **core:** task list exclusion, display ID regex, dynamic indent ([#96])
  ([a106c8a])
- **ci:** add write and run permissions for e2e tests ([e9d4319])
- **repo:** exclude generated SVG diagrams from deno fmt ([551bc3b])
- **docs:** remove Typst/Touying features from cheat sheet ([07d52cb])

### Features

- **core:** wire parseSource into compiler and CLI validate ([#148]) ([#152])
  ([c25d12c])
- **core:** tree-sitter source parser for doc comment extraction ([#129])
  ([1c28c90])
- **cli:** report subcommand with filters ([#122]) ([31a0238]), closes [#37]
- **core:** traceability matrix and coverage reports ([#120]) ([9af3ea9]),
  closes [#35], closes #36
- **core:** JSON export schema and serialization helper ([#31]) ([9ec0a03])
- **cli:** show, context, and dependents query commands ([#32], [#33], [#34])
  ([4c66c3c])
- **core:** compiler with traceability graph ([#30], [#95]) ([#114])
  ([a497dfb]), closes [#30], closes #95
- **cli:** validate subcommand with exit codes and --strict ([#24]) ([#109])
  ([71b7a34]), closes [#24]
- **core:** structural and reference validation ([#20], [#21]) ([#107])
  ([d27df54]), closes [#20], closes #21
- **cli:** format subcommand with file args and --check mode ([#17]) ([#106])
  ([58acd8b]), closes [#17]
- **core:** ULID assignment for entries missing Id ([#15]) ([#105]) ([c7af3e1]),
  closes [#15]
- **core:** attribute block normalization ([#16]) ([#102]) ([f751bce])
- **core:** inline reference detection ([#101]) ([2ad1b1d])
- **core:** directive extraction from HTML comments ([#99]) ([a9a3398])
- **core:** caption detection for tables and figures ([#14]) ([#100])
  ([a2a8103])
- **core:** entry exclusion checks from AST spec §1 ([#98]) ([7a7555f])
- **core:** implement markdown entry extraction and attribute parsing
  ([0f813f9])
- **core:** add project discovery and config schema validation ([#88])
  ([d67a0ee]), closes [#6], [#7]
- **cli:** add subcommand routing with Cliffy ([#87]) ([df08c76]), closes [#5],
  [#4]
- **core:** add library module, model types, and public exports ([#86])
  ([e46d7a2]), closes [#5]

[0.2.0]: https://github.com/driftsys/markspec/compare/v0.1.0...v0.2.0
[21ce65b]: https://github.com/driftsys/markspec/commit/21ce65b
[d31af1e]: https://github.com/driftsys/markspec/commit/d31af1e
[#137]: https://github.com/driftsys/markspec/issues/137
[8440030]: https://github.com/driftsys/markspec/commit/8440030
[89e0f23]: https://github.com/driftsys/markspec/commit/89e0f23
[d5b4745]: https://github.com/driftsys/markspec/commit/d5b4745
[#91]: https://github.com/driftsys/markspec/issues/91
[#90]: https://github.com/driftsys/markspec/issues/90
[#89]: https://github.com/driftsys/markspec/issues/89
[0e97943]: https://github.com/driftsys/markspec/commit/0e97943
[#149]: https://github.com/driftsys/markspec/issues/149
[#150]: https://github.com/driftsys/markspec/issues/150
[#151]: https://github.com/driftsys/markspec/issues/151
[#153]: https://github.com/driftsys/markspec/issues/153
[b1df78b]: https://github.com/driftsys/markspec/commit/b1df78b
[#110]: https://github.com/driftsys/markspec/issues/110
[65347f3]: https://github.com/driftsys/markspec/commit/65347f3
[#117]: https://github.com/driftsys/markspec/issues/117
[8177909]: https://github.com/driftsys/markspec/commit/8177909
[#111]: https://github.com/driftsys/markspec/issues/111
[#112]: https://github.com/driftsys/markspec/issues/112
[#113]: https://github.com/driftsys/markspec/issues/113
[#118]: https://github.com/driftsys/markspec/issues/118
[#119]: https://github.com/driftsys/markspec/issues/119
[#124]: https://github.com/driftsys/markspec/issues/124
[53b5397]: https://github.com/driftsys/markspec/commit/53b5397
[#123]: https://github.com/driftsys/markspec/issues/123
[71a37bd]: https://github.com/driftsys/markspec/commit/71a37bd
[b610845]: https://github.com/driftsys/markspec/commit/b610845
[253093f]: https://github.com/driftsys/markspec/commit/253093f
[0faa129]: https://github.com/driftsys/markspec/commit/0faa129
[ebd35d6]: https://github.com/driftsys/markspec/commit/ebd35d6
[83e3770]: https://github.com/driftsys/markspec/commit/83e3770
[a106c8a]: https://github.com/driftsys/markspec/commit/a106c8a
[#96]: https://github.com/driftsys/markspec/issues/96
[e9d4319]: https://github.com/driftsys/markspec/commit/e9d4319
[551bc3b]: https://github.com/driftsys/markspec/commit/551bc3b
[07d52cb]: https://github.com/driftsys/markspec/commit/07d52cb
[c25d12c]: https://github.com/driftsys/markspec/commit/c25d12c
[#148]: https://github.com/driftsys/markspec/issues/148
[#152]: https://github.com/driftsys/markspec/issues/152
[1c28c90]: https://github.com/driftsys/markspec/commit/1c28c90
[#129]: https://github.com/driftsys/markspec/issues/129
[31a0238]: https://github.com/driftsys/markspec/commit/31a0238
[#122]: https://github.com/driftsys/markspec/issues/122
[#37]: https://github.com/driftsys/markspec/issues/37
[9af3ea9]: https://github.com/driftsys/markspec/commit/9af3ea9
[#120]: https://github.com/driftsys/markspec/issues/120
[#35]: https://github.com/driftsys/markspec/issues/35
[9ec0a03]: https://github.com/driftsys/markspec/commit/9ec0a03
[#31]: https://github.com/driftsys/markspec/issues/31
[4c66c3c]: https://github.com/driftsys/markspec/commit/4c66c3c
[#32]: https://github.com/driftsys/markspec/issues/32
[#33]: https://github.com/driftsys/markspec/issues/33
[#34]: https://github.com/driftsys/markspec/issues/34
[a497dfb]: https://github.com/driftsys/markspec/commit/a497dfb
[#30]: https://github.com/driftsys/markspec/issues/30
[#95]: https://github.com/driftsys/markspec/issues/95
[#114]: https://github.com/driftsys/markspec/issues/114
[71b7a34]: https://github.com/driftsys/markspec/commit/71b7a34
[#24]: https://github.com/driftsys/markspec/issues/24
[#109]: https://github.com/driftsys/markspec/issues/109
[d27df54]: https://github.com/driftsys/markspec/commit/d27df54
[#20]: https://github.com/driftsys/markspec/issues/20
[#21]: https://github.com/driftsys/markspec/issues/21
[#107]: https://github.com/driftsys/markspec/issues/107
[58acd8b]: https://github.com/driftsys/markspec/commit/58acd8b
[#17]: https://github.com/driftsys/markspec/issues/17
[#106]: https://github.com/driftsys/markspec/issues/106
[c7af3e1]: https://github.com/driftsys/markspec/commit/c7af3e1
[#15]: https://github.com/driftsys/markspec/issues/15
[#105]: https://github.com/driftsys/markspec/issues/105
[f751bce]: https://github.com/driftsys/markspec/commit/f751bce
[#16]: https://github.com/driftsys/markspec/issues/16
[#102]: https://github.com/driftsys/markspec/issues/102
[2ad1b1d]: https://github.com/driftsys/markspec/commit/2ad1b1d
[#101]: https://github.com/driftsys/markspec/issues/101
[a9a3398]: https://github.com/driftsys/markspec/commit/a9a3398
[#99]: https://github.com/driftsys/markspec/issues/99
[a2a8103]: https://github.com/driftsys/markspec/commit/a2a8103
[#14]: https://github.com/driftsys/markspec/issues/14
[#100]: https://github.com/driftsys/markspec/issues/100
[7a7555f]: https://github.com/driftsys/markspec/commit/7a7555f
[#98]: https://github.com/driftsys/markspec/issues/98
[0f813f9]: https://github.com/driftsys/markspec/commit/0f813f9
[d67a0ee]: https://github.com/driftsys/markspec/commit/d67a0ee
[#88]: https://github.com/driftsys/markspec/issues/88
[#6]: https://github.com/driftsys/markspec/issues/6
[#7]: https://github.com/driftsys/markspec/issues/7
[df08c76]: https://github.com/driftsys/markspec/commit/df08c76
[#87]: https://github.com/driftsys/markspec/issues/87
[#5]: https://github.com/driftsys/markspec/issues/5
[#4]: https://github.com/driftsys/markspec/issues/4
[e46d7a2]: https://github.com/driftsys/markspec/commit/e46d7a2
[#86]: https://github.com/driftsys/markspec/issues/86

## [0.1.0] (2026-03-23)

### Features

- **spec:** shared design tokens with Typst + CSS generation ([c82ac5e])
- **typst:** integrate Touying for slide decks, polish package ([8ee097a])
- **typst:** scaffold markspec-typst package with doc and deck templates
  ([3b8a647])

### Bug Fixes

- **repo:** use import map for script deps, remove unused ptToRem ([5f10e26])
- **spec:** namespace CSS tokens, add Google Fonts import ([966ea89])
- **repo:** move tokens guard to hook, keep script unconditional ([d4c629b])
- **repo:** only check tokens when tokens.yaml is staged ([7af6d15])

### Documentation

- **spec:** write typography specification with visual examples ([c251103])
- **repo:** add ADR/SAD templates and MarkSpec cheat sheet ([ab4a698])

[0.1.0]: https://github.com/driftsys/markspec/compare/v0.0.3...v0.1.0
[c82ac5e]: https://github.com/driftsys/markspec/commit/c82ac5e
[8ee097a]: https://github.com/driftsys/markspec/commit/8ee097a
[3b8a647]: https://github.com/driftsys/markspec/commit/3b8a647
[5f10e26]: https://github.com/driftsys/markspec/commit/5f10e26
[966ea89]: https://github.com/driftsys/markspec/commit/966ea89
[d4c629b]: https://github.com/driftsys/markspec/commit/d4c629b
[7af6d15]: https://github.com/driftsys/markspec/commit/7af6d15
[c251103]: https://github.com/driftsys/markspec/commit/c251103
[ab4a698]: https://github.com/driftsys/markspec/commit/ab4a698

## [0.0.3] (2026-03-23)

### Bug Fixes

- **ci:** skip type check and tests in dnt build, use package import map
  ([0c2062a])

[0.0.3]: https://github.com/driftsys/markspec/compare/v0.0.2...v0.0.3
[0c2062a]: https://github.com/driftsys/markspec/commit/0c2062a

## [0.0.2] (2026-03-23)

### Documentation

- **repo:** add JSR and docs badges to README ([b7c042c])
- **repo:** add Node.js compatibility rule to AGENTS.md ([06ccb1d])

### Bug Fixes

- **ci:** use npm provenance for trusted publishing ([4873a20])

[0.0.2]: https://github.com/driftsys/markspec/compare/v0.0.1...v0.0.2
[b7c042c]: https://github.com/driftsys/markspec/commit/b7c042c
[06ccb1d]: https://github.com/driftsys/markspec/commit/06ccb1d
[4873a20]: https://github.com/driftsys/markspec/commit/4873a20

## 0.0.1 (2026-03-23)

### Bug Fixes

- **docs:** add viewport meta tag, parameterize book-dev task ([f8e6375])
- **ci:** exclude docs/index.html from deno fmt ([d8e26df])
- **ci:** work around git-std install.sh cleanup bug ([39be50d])

### Documentation

- **repo:** add PR review rule to AGENTS.md ([dd0f0f1])
- **repo:** add CI and license badges to README ([f1f0101])
- **repo:** wrap bare URLs in CODE_OF_CONDUCT.md ([0d30ef6])

[f8e6375]: https://github.com/driftsys/markspec/commit/f8e6375
[d8e26df]: https://github.com/driftsys/markspec/commit/d8e26df
[39be50d]: https://github.com/driftsys/markspec/commit/39be50d
[dd0f0f1]: https://github.com/driftsys/markspec/commit/dd0f0f1
[f1f0101]: https://github.com/driftsys/markspec/commit/f1f0101
[0d30ef6]: https://github.com/driftsys/markspec/commit/0d30ef6
