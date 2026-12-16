# OBX MHV1, unmapped, JSON → openEHR

Catalog id `obx-mhv1-unmapped-json-to-openehr` (and mapped `obx-mhv1-mapped-json-to-openehr`) in `examples/example-sets.json`.
Loads the Obstetrix MHV1 JSON Schema and four instance files, targeting the
resolved MHV1 Prenatal visit openEHR Web Template.

| File | Description |
|------|-------------|
| `source-schema/obx-mhv1.review-1.schema.json` | JSON Schema for an MHV1 export (array of rows) |
| `source-instance/1-primigravida-basprogram.json` | First pregnancy, Basprogram |
| `source-instance/2-ivf-multipara.json` | IVF, previous pregnancies, MHV3 |
| `source-instance/3-komplex-mhv3.json` | Complex social/medical history, MHV3 |
| `source-instance/4-nightly-primigravida.json` | Nightly CI fixture (primigravida, Basprogram) |

Source schema, instances, and the OBX MHV1 mapping live under
`test/fixtures/Obstetrix-MHV1/`. Target schema is the shared Web Template at
`test/fixtures/Obstetric-legacy-via-generic-entry/MHV1/target-schema/mhv1-prenatal-visit.encounter.v1.wt.json`
(see `target/README.md`).
