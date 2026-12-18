# MHV1 generic-entry mapping

Rescaffolded (`#405`) clinical mapping from the four `generic-obstetrix-mhv1-v1` Simplified FLAT compositions onto the `MHV1- Prenatal visit.encounter.v1` Web Template. The Blockly workspace was produced via `scripts/apply-example-mapping.ts` (`import_suggestions`) rather than hand-editing `mapping.blockly.json`.

Instance encoding is Simplified FLAT. Conditional **Include when** wrappers emit optional observations, sections, and events only when matching source fields are present:

- enrolment weight (`vikt`), height (`langd`), and `lokreg` under General information (`at0.6`)
- `Living and work env problems` (`bostadprobtext`)
- infertility specific problem/diagnosis detail (`ofrivbarnlosingen == 0`) and IVF cluster (`ofrivbarnlosivf == 1`)
- last menstrual period (`senastmens`), menstrual cycle (`regelbmenstext`), pregnancy confirmation (`gravpos`), contraceptive/IUD section (`spiralkvartext` present and not `"Ej angivet"`), EDD (`berakforsm`), and ultrasound EDD cluster (`berakforul`)
- medical/family history section (`at0.28`), heredity (`hereditet`), and previous diagnoses (`psyk`, `gynekolog`, `endokrina`, `urinvagsinf`, `lung`)
- specific medication detail (`m1medicinering:0/preperat`)
- blood transfusion detail (`tidblodtrans == 1`)
- snus summary (`snusforegravtext` or `snusinskrtext`), clinical assessment (`bedomningtext`), and clinical notes (`anteckning`)

Mapped on the composition and across sections: category (`openEHR 433 event`), `start_time`, setting (`229`), `composer` (name + `barnmorska` id), `health_care_facility`, `other_context` (`care_unit`, `registration_details`, `metadata_obstetrix`), weight/height/`lokreg`, living arrangement/occupation/workplace/environment problems, involuntary childlessness screening + IVF details, LMP/cycle/pregnancy test/IUD/EDD (`berakforsm`, `berakforul`, `berakforet`), heredity + coded diagnosis summary, medication screening + first `m1medicinering:0` entry, blood transfusion screening + details, clinical assessment & notes, and coded `local_terms*` lifestyle summaries for tobacco, snus, alcohol, and substances.

## Certainty (13 preserved AI-draft review items)

Guesses carry `confidence` (percent) and a block comment; the 13 original AI-draft review items (6 elements + 7 RM attributes) are preserved with their original annotations and questions in `mhv1-generic.intehrgrator-suggestions.json`:

- **85** — weight units assumed `kg` (`vikt` is a bare number)
- **75** — `bedomningtext` on the bedömning text element
- **70** — composer id from `barnmorska`, identifier type `local`
- **70** — both snus texts, placed by the Swedish names
- **65** — weight event time and history origin reuse `context/start_time`
- **60** — EDD is `berakforsm` (senaste mens), alongside optional `berakforul` (ultraljud) and `berakforet` (ET)

Direct copies for category, setting, start time, care unit, and LMP also keep their review comments (no confidence %). Expanded rescaffolded mappings reuse verified source paths without AI-draft review flags.

## Intentionally unmapped

- `Personnummer` is absent in the `generic-obstetrix-mhv1-v1` source schema and instances.
- Repeating FLAT suffixes (`m1tidigaregraviditeter:0..N` and secondary `m1medicinering:1..2`) are omitted here; see `Obstetrix-MHV1` (`obx-mhv1-mapped-json-to-openehr`) for full JSON-array `for_each_list` loops over prior pregnancies and all medications.
- `at0005.5` (`lifestyle_risk_factors/observation`, AUDIT) and Tobacco `at0089`/`at0043` (`Overall status`/`Overall description`) remain intentionally unmapped so `#373` validation fixtures and Treemap inline-editor tests continue to exercise an unmapped observation and clean unmapped lifestyle leaves.
