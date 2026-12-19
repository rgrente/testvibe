# Changelog

# [1.19.0](https://github.com/rgrente/testvibe/compare/v1.18.0...v1.19.0) (2026-12-19)


### Bug Fixes

* **security,db,docker:** harden admin auth, enable SQLite pragmas and non-root container ([#110](https://github.com/rgrente/testvibe/issues/110)) ([febad3e](https://github.com/rgrente/testvibe/commit/febad3e00d1271a5a0290c8dbe9f0b05a686fdf1))


### Features

* **backup,gedcom:** volume-safe NDJSON backup, /admin/backup UI and GEDCOM 5.5.1 fidelity ([#113](https://github.com/rgrente/testvibe/issues/113)) ([051f0a7](https://github.com/rgrente/testvibe/commit/051f0a795bc179c81f7c921a8b8dc2fe3b63ca70))
* **dates,media,geocode:** support partial genealogy dates, strip EXIF, clean media and serialize Nominatim ([#111](https://github.com/rgrente/testvibe/issues/111)) ([323fbfc](https://github.com/rgrente/testvibe/commit/323fbfc03af65018ef8b7b654c7fc1b6e2f9902a))
* **perf,privacy:** batch SQLite queries, cache SSR privacy view and refine living status ([#112](https://github.com/rgrente/testvibe/issues/112)) ([d28f3cc](https://github.com/rgrente/testvibe/commit/d28f3cc7ef794bc4d7f2b732edd6bcadfcc37372)), closes [#111](https://github.com/rgrente/testvibe/issues/111)
* **web,ci:** deliver Vague 3 Sosa fan tree, mobile views, desktop profile, map/timeline UX, a11y and blocking visual CI ([#114](https://github.com/rgrente/testvibe/issues/114)) ([29d6c72](https://github.com/rgrente/testvibe/commit/29d6c725dc40b4ac7b48294ad6332edb2340ee67))

# [1.18.0](https://github.com/rgrente/testvibe/compare/v1.17.0...v1.18.0) (2026-09-01)


### Features

* **core:** add complete backup and restore ([#107](https://github.com/rgrente/testvibe/issues/107)) ([b158f09](https://github.com/rgrente/testvibe/commit/b158f096caa63612388fed8c3e5411967a7f9f11)), closes [#42](https://github.com/rgrente/testvibe/issues/42)

# [1.17.0](https://github.com/rgrente/testvibe/compare/v1.16.0...v1.17.0) (2026-09-01)


### Features

* **web:** compact tree controls and add mobile edit access ([#108](https://github.com/rgrente/testvibe/issues/108)) ([6489e55](https://github.com/rgrente/testvibe/commit/6489e552a80b1d7664c57d50fa56f1096d30fa39)), closes [#106](https://github.com/rgrente/testvibe/issues/106)

# [1.16.0](https://github.com/rgrente/testvibe/compare/v1.15.1...v1.16.0) (2026-09-01)


### Features

* atomicité et intégrité généalogique ([#103](https://github.com/rgrente/testvibe/issues/103)) ([2a56145](https://github.com/rgrente/testvibe/commit/2a5614540aa68d22976d978de333a3fa586ebbb7)), closes [#95](https://github.com/rgrente/testvibe/issues/95)

## [1.15.1](https://github.com/rgrente/testvibe/compare/v1.15.0...v1.15.1) (2026-08-31)


### Bug Fixes

* restore canonical admin redirects and public visibility ([#105](https://github.com/rgrente/testvibe/issues/105)) ([dc88681](https://github.com/rgrente/testvibe/commit/dc88681dbd6815e2e2f699c50486bf425979246f)), closes [#104](https://github.com/rgrente/testvibe/issues/104)

# [1.15.0](https://github.com/rgrente/testvibe/compare/v1.14.1...v1.15.0) (2026-08-31)


### Features

* **web:** protect living persons and private content ([#100](https://github.com/rgrente/testvibe/issues/100)) ([970a278](https://github.com/rgrente/testvibe/commit/970a2785421f45c7ea6591b46de88e96d36954dd)), closes [#41](https://github.com/rgrente/testvibe/issues/41)

## [1.14.1](https://github.com/rgrente/testvibe/compare/v1.14.0...v1.14.1) (2026-08-31)


### Bug Fixes

* **web:** validate admin login against canonical origin ([#102](https://github.com/rgrente/testvibe/issues/102)) ([526baf0](https://github.com/rgrente/testvibe/commit/526baf0fca4c67c092e7154834333e97c510508b)), closes [#101](https://github.com/rgrente/testvibe/issues/101)

# [1.14.0](https://github.com/rgrente/testvibe/compare/v1.13.0...v1.14.0) (2026-08-31)


### Features

* **web:** secure admin sessions and media routes ([#99](https://github.com/rgrente/testvibe/issues/99)) ([1b0bd9a](https://github.com/rgrente/testvibe/commit/1b0bd9a10158b36eb5720f2e8ee4f4313107899f)), closes [#94](https://github.com/rgrente/testvibe/issues/94)

# [1.13.0](https://github.com/rgrente/testvibe/compare/v1.12.1...v1.13.0) (2026-08-28)


### Features

* **web:** harmonise public layout and tree toolbar ([#93](https://github.com/rgrente/testvibe/issues/93)) ([a76fda2](https://github.com/rgrente/testvibe/commit/a76fda24cf79f8646567047ee1355d08c010ba35)), closes [#92](https://github.com/rgrente/testvibe/issues/92)

## [1.12.1](https://github.com/rgrente/testvibe/compare/v1.12.0...v1.12.1) (2026-08-28)


### Bug Fixes

* **web:** close final accessibility gaps ([#91](https://github.com/rgrente/testvibe/issues/91)) ([d8e44eb](https://github.com/rgrente/testvibe/commit/d8e44eb05bc97634d05fa9066bdf67867903eb35)), closes [#85](https://github.com/rgrente/testvibe/issues/85)

# [1.12.0](https://github.com/rgrente/testvibe/compare/v1.11.0...v1.12.0) (2026-08-28)


### Features

* **web:** align secondary views with reference ([#90](https://github.com/rgrente/testvibe/issues/90)) ([9ebce4a](https://github.com/rgrente/testvibe/commit/9ebce4a3ee402e0d0832cdc784740017ddf17cde))

# [1.11.0](https://github.com/rgrente/testvibe/compare/v1.10.0...v1.11.0) (2026-08-28)


### Features

* **web:** redesign responsive person profile ([#89](https://github.com/rgrente/testvibe/issues/89)) ([49619bd](https://github.com/rgrente/testvibe/commit/49619bd27bd8ce483d506d9e1700b3beb20ddfe3)), closes [#85](https://github.com/rgrente/testvibe/issues/85)

# [1.10.0](https://github.com/rgrente/testvibe/compare/v1.9.0...v1.10.0) (2026-08-28)


### Features

* **web:** align timeline with reference design ([#88](https://github.com/rgrente/testvibe/issues/88)) ([8cb4adf](https://github.com/rgrente/testvibe/commit/8cb4adf11e97ef9ed3e39561773d70c013d8f0ca))

# [1.9.0](https://github.com/rgrente/testvibe/compare/v1.8.0...v1.9.0) (2026-08-28)


### Features

* **web:** align tree views with desktop and mobile mockups ([#87](https://github.com/rgrente/testvibe/issues/87)) ([315b534](https://github.com/rgrente/testvibe/commit/315b534ac3f6323af5209b26758a3a29cb7395bd)), closes [#85](https://github.com/rgrente/testvibe/issues/85)

# [1.8.0](https://github.com/rgrente/testvibe/compare/v1.7.1...v1.8.0) (2026-08-27)


### Features

* **web:** add responsive application shell ([#86](https://github.com/rgrente/testvibe/issues/86)) ([6f4deb5](https://github.com/rgrente/testvibe/commit/6f4deb51a41721f27c12496419cd9e0837d7bf64)), closes [#85](https://github.com/rgrente/testvibe/issues/85)

## [1.7.1](https://github.com/rgrente/testvibe/compare/v1.7.0...v1.7.1) (2026-08-27)


### Bug Fixes

* **web:** add safe filiation routing fallback ([#84](https://github.com/rgrente/testvibe/issues/84)) ([9dcbd42](https://github.com/rgrente/testvibe/commit/9dcbd426e9aee7c7ad4cc5e79b05c44858c39157)), closes [#83](https://github.com/rgrente/testvibe/issues/83)

# [1.7.0](https://github.com/rgrente/testvibe/compare/v1.6.0...v1.7.0) (2026-08-27)


### Features

* **web:** discipline family tree layout and links ([#82](https://github.com/rgrente/testvibe/issues/82)) ([86560d0](https://github.com/rgrente/testvibe/commit/86560d0e9a03e7f5848b9f4d9eb11f8922175b14)), closes [#81](https://github.com/rgrente/testvibe/issues/81)

# [1.6.0](https://github.com/rgrente/testvibe/compare/v1.5.0...v1.6.0) (2026-08-27)


### Features

* **core:** project canonical family events ([#80](https://github.com/rgrente/testvibe/issues/80)) ([f828e2f](https://github.com/rgrente/testvibe/commit/f828e2ff370fc779b15c84e86b8099f36dfbba46)), closes [#79](https://github.com/rgrente/testvibe/issues/79)

# [1.5.0](https://github.com/rgrente/testvibe/compare/v1.4.0...v1.5.0) (2026-08-26)


### Features

* **web:** add family statistics dashboard ([#78](https://github.com/rgrente/testvibe/issues/78)) ([6bdad5c](https://github.com/rgrente/testvibe/commit/6bdad5c71de4efb66d90068533288db8316b4435)), closes [#63](https://github.com/rgrente/testvibe/issues/63)

# [1.4.0](https://github.com/rgrente/testvibe/compare/v1.3.0...v1.4.0) (2026-08-26)


### Features

* **web:** add keyboard navigation to place autocomplete ([#77](https://github.com/rgrente/testvibe/issues/77)) ([92c2472](https://github.com/rgrente/testvibe/commit/92c2472c616d04311e98924403458cab9d8639d9))

# [1.3.0](https://github.com/rgrente/testvibe/compare/v1.2.1...v1.3.0) (2026-08-26)


### Features

* ajouter une vue arbre en éventail ([#76](https://github.com/rgrente/testvibe/issues/76)) ([cbf2c0f](https://github.com/rgrente/testvibe/commit/cbf2c0f79d0f4686dfca6d1b0731eab089410ca0)), closes [#65](https://github.com/rgrente/testvibe/issues/65)

## [1.2.1](https://github.com/rgrente/testvibe/compare/v1.2.0...v1.2.1) (2026-08-26)


### Bug Fixes

* **web:** l'arbre occupe toute la largeur d'écran sur desktop ([#75](https://github.com/rgrente/testvibe/issues/75)) ([5aa6ca0](https://github.com/rgrente/testvibe/commit/5aa6ca0e7077616cb1aa53a2f3659c2120cb7eb4))

# [1.2.0](https://github.com/rgrente/testvibe/compare/v1.1.0...v1.2.0) (2026-08-26)


### Features

* refonte de la timeline en vue ascendants ([#74](https://github.com/rgrente/testvibe/issues/74)) ([3e932d5](https://github.com/rgrente/testvibe/commit/3e932d540a14ee9c318ac503f0fa79ee9e44dd0e)), closes [#72](https://github.com/rgrente/testvibe/issues/72)

# [1.1.0](https://github.com/rgrente/testvibe/compare/v1.0.0...v1.1.0) (2026-08-26)


### Features

* ajouter la version de release au footer ([#73](https://github.com/rgrente/testvibe/issues/73)) ([ff5d0b4](https://github.com/rgrente/testvibe/commit/ff5d0b4c46989b9e59a42b781513755cf2df2602)), closes [#71](https://github.com/rgrente/testvibe/issues/71)

# 1.0.0 (2026-08-26)


### Bug Fixes

* **ci:** bump CI Node.js to 22 to match pnpm 11 requirement ([617a6e1](https://github.com/rgrente/testvibe/commit/617a6e11a30c653c6a186848c237bf66cf26f75b))
* **ci:** run build before lint ([aea0ed3](https://github.com/rgrente/testvibe/commit/aea0ed323e91cd6f99f08e2f249ce06b498cc807))
* **ci:** stop pinning pnpm version in action-setup ([5d7a69f](https://github.com/rgrente/testvibe/commit/5d7a69f85f5657cb1b11ec257b695dbd92d6f580))
* **ci:** trigger workflow on push to all branches ([39e0d6b](https://github.com/rgrente/testvibe/commit/39e0d6bedabdc302deb324437e0ff72f66e4ae86))
* **core:** filter family tree to direct lineage ([b131a3c](https://github.com/rgrente/testvibe/commit/b131a3c1970b5d3df469c21e038a5f3452ed33e6))
* **db:** correct out-of-order timestamp in migration journal ([0df6983](https://github.com/rgrente/testvibe/commit/0df698378f8d569b8dd0ef9028235260ad301662))
* **timeline:** include biographical dates ([#19](https://github.com/rgrente/testvibe/issues/19)) ([7792670](https://github.com/rgrente/testvibe/commit/779267023914bb13df7f3965647f697de82bef91))
* **timeline:** résout le chevauchement des événements et les dates inexploitables ([4327ff1](https://github.com/rgrente/testvibe/commit/4327ff1e7e36b43a55b396deda253f07972fa45e))
* **web:** hide biological filiation labels ([#11](https://github.com/rgrente/testvibe/issues/11)) ([930f03e](https://github.com/rgrente/testvibe/commit/930f03eaa4c72e8b7cb7c90724ad79281b440940))
* **web:** stop unanchored units from dragging anchored neighbors off-center ([e3c9ca3](https://github.com/rgrente/testvibe/commit/e3c9ca3e49fe867cab09ea00a9fe5778aae14766))


### Features

* **#22:** mode édition protégé par cookie — Phase 3 ([095acc7](https://github.com/rgrente/testvibe/commit/095acc765e18e6b121dfe3c3485bf46606040458)), closes [#22](https://github.com/rgrente/testvibe/issues/22)
* **#23:** import/export GEDCOM 5.5.1 (Phase 4) ([e5fa1de](https://github.com/rgrente/testvibe/commit/e5fa1de16f3febfc2851910ca0bc8a3687c43340)), closes [#23](https://github.com/rgrente/testvibe/issues/23) [#23](https://github.com/rgrente/testvibe/issues/23)
* **#24:** Phase 5 — médias, timeline, recherche ([5670c9b](https://github.com/rgrente/testvibe/commit/5670c9bdf2f3e0c94cb92d55d080a48ba6db4a39)), closes [#24](https://github.com/rgrente/testvibe/issues/24)
* add birth names to people ([3dd8195](https://github.com/rgrente/testvibe/commit/3dd8195206562d0ab793a37537eb27e6b4890eda))
* ajouter les types et lieux des unions ([#32](https://github.com/rgrente/testvibe/issues/32)) ([55646fb](https://github.com/rgrente/testvibe/commit/55646fb4e79670600b1889647fa7c12afbf19ac4))
* ajouter lieux et carte geographique de la famille ([#25](https://github.com/rgrente/testvibe/issues/25)) ([ba125e9](https://github.com/rgrente/testvibe/commit/ba125e9102eb6e71ac11d8036d07e174a444a8e2))
* **carte:** afficher toutes les personnes, vivantes incluses ([#28](https://github.com/rgrente/testvibe/issues/28)) ([1b8465b](https://github.com/rgrente/testvibe/commit/1b8465b9f3e881c8ae5d4ffe8ebcf70e3169609e))
* **ci:** automate semantic releases and Docker image tags ([#58](https://github.com/rgrente/testvibe/issues/58)) ([90ca6fa](https://github.com/rgrente/testvibe/commit/90ca6fa444d0017b49b783135ec2e22a41ef22dc)), closes [#56](https://github.com/rgrente/testvibe/issues/56)
* **ci:** build and push a Docker image to GHCR ([c4204fd](https://github.com/rgrente/testvibe/commit/c4204fd3e0c0ffab8b633b4f379bf9871508d539))
* **core,db:** modèle de domaine généalogique Person/Union/Filiation (Phase 1) ([147294f](https://github.com/rgrente/testvibe/commit/147294f1f21d1960efa41bd37176be3854626152))
* **core:** add siblings to family tree via all filiation types ([#12](https://github.com/rgrente/testvibe/issues/12)) ([73081f3](https://github.com/rgrente/testvibe/commit/73081f37efdcb77644cfab0525f38363bb435747))
* **core:** sync auto naissance/décès en événements de premier niveau ([#27](https://github.com/rgrente/testvibe/issues/27)) ([c63daea](https://github.com/rgrente/testvibe/commit/c63daea3a1b03fece5ea42b26bf13afe5c8ea201))
* create filiations in atomic batches ([15d18ce](https://github.com/rgrente/testvibe/commit/15d18ce37a4c254a352ccb19495aee4b775294d6))
* rappeler les prochains anniversaires ([#69](https://github.com/rgrente/testvibe/issues/69)) ([28a9a25](https://github.com/rgrente/testvibe/commit/28a9a254b610919e74c176db715c70c6f431e978)), closes [#67](https://github.com/rgrente/testvibe/issues/67)
* **timeline:** condenser les lignes et utiliser des couleurs HSL par personne ([5cb361d](https://github.com/rgrente/testvibe/commit/5cb361dc89e214f5fe8437649d3c51405d1a663e))
* **tree:** include partner family branches ([#13](https://github.com/rgrente/testvibe/issues/13)) ([9b3291d](https://github.com/rgrente/testvibe/commit/9b3291d863e6c2a9af4084b1f05df566439865c3))
* **web,core:** arbre généalogique interactif — Phase 2 ([#21](https://github.com/rgrente/testvibe/issues/21)) ([f1e1aee](https://github.com/rgrente/testvibe/commit/f1e1aeeb820a392ec011bb62f08417492fbcfbab))
* **web:** actually center anchored units instead of left-packing them ([e9e1c11](https://github.com/rgrente/testvibe/commit/e9e1c116956a9d245d368ccef0543ae8b7b2eed5))
* **web:** add edit mode navigation ([#23](https://github.com/rgrente/testvibe/issues/23)) ([e9ba9ad](https://github.com/rgrente/testvibe/commit/e9ba9adb842bd8aa878464defa36389ba3bc7f18))
* **web:** add family timeline page ([#18](https://github.com/rgrente/testvibe/issues/18)) ([a7f5b92](https://github.com/rgrente/testvibe/commit/a7f5b92b8db93c1bc108f545947ed9ea71bf78f8))
* **web:** add global site header ([#17](https://github.com/rgrente/testvibe/issues/17)) ([97b54b9](https://github.com/rgrente/testvibe/commit/97b54b9a7d813842607679b0d7f43ae65cc167e9))
* **web:** add tree navigation to the header ([5616a02](https://github.com/rgrente/testvibe/commit/5616a0258dbecd63c2a8f173ff265996a6ed66ba))
* **web:** anchor ancestor/descendant ordering on the root generation ([059b3cf](https://github.com/rgrente/testvibe/commit/059b3cfce3c55c17a86503486b8527945e44ed77))
* **web:** distribute cluster overlap resolution symmetrically ([639433c](https://github.com/rgrente/testvibe/commit/639433c38d0712aa8536346c8affdb83133fc7a2))
* **web:** géocodage + autocomplétion des villes dans l'édition admin ([#26](https://github.com/rgrente/testvibe/issues/26)) ([d7f97a7](https://github.com/rgrente/testvibe/commit/d7f97a70bfe5392154bc60558c49fbd501339643))
* **web:** improve family tree canvas readability ([2461e38](https://github.com/rgrente/testvibe/commit/2461e383686c00eb9637453a041c63759ab826fc))
* **web:** migrate interface to Tailwind CSS 4 ([#57](https://github.com/rgrente/testvibe/issues/57)) ([e0da8ea](https://github.com/rgrente/testvibe/commit/e0da8ea94276285ea1584d104c46299ec68e0655)), closes [#45](https://github.com/rgrente/testvibe/issues/45)
* **web:** order children by birth date, men left in couples ([2485bd6](https://github.com/rgrente/testvibe/commit/2485bd6c51c2a7fbf5588a253bcedc4ac1cf1bba))
* **web:** select tree root on person click ([#16](https://github.com/rgrente/testvibe/issues/16)) ([965e808](https://github.com/rgrente/testvibe/commit/965e80814a9753fb639a96c8390857779576c1a6))

All notable changes to this project are recorded automatically from Conventional Commits by semantic-release.
