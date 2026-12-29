// Pinned Mozilla Firefox Translations (Bergamot/Marian) model catalog (MPL-2.0).
// Every file carries its exact size and SHA-256 checksum verified on download.

export const CDN_BASE = 'https://firefox-settings-attachments.cdn.mozilla.net/'

/** Supported languages. Featured ones (en, ru, de, fr, ro) appear first. */
export const LANGUAGES = [
  { code: "en", native: "English", featured: true },
  { code: "ru", native: "Русский", featured: true },
  { code: "de", native: "Deutsch", featured: true },
  { code: "fr", native: "Français", featured: true },
  { code: "ro", native: "Română", featured: true },
  { code: "es", native: "Español", featured: false },
  { code: "it", native: "Italiano", featured: false },
  { code: "pt", native: "Português", featured: false },
  { code: "uk", native: "Українська", featured: false },
  { code: "pl", native: "Polski", featured: false },
  { code: "nl", native: "Nederlands", featured: false },
  { code: "cs", native: "Čeština", featured: false },
  { code: "tr", native: "Türkçe", featured: false },
  { code: "bg", native: "Български", featured: false },
  { code: "hu", native: "Magyar", featured: false },
  { code: "el", native: "Ελληνικά", featured: false },
  { code: "sv", native: "Svenska", featured: false },
  { code: "fi", native: "Suomi", featured: false },
  { code: "da", native: "Dansk", featured: false },
  { code: "sk", native: "Slovenčina", featured: false },
  { code: "sl", native: "Slovenščina", featured: false },
  { code: "hr", native: "Hrvatski", featured: false },
]

export const LANGUAGE_CODES = new Set(LANGUAGES.map((l) => l.code))

/** Direct translation models (all pivot cleanly through English when translating between non-English languages). */
export const MODELS = {
  "en-ru": {
    fast: {
      version: "1.0a2",
      model: { path: "main-workspace/translations-models/0ed2208e-01d5-4251-9fcd-5ad2167ba456.bin", size: 17141051, sha256: "01db60f75a54ef39c617cbdfdd78759a6a216576efa9a9088da8a6433d90af77" },
      vocab: { path: "main-workspace/translations-models/d410fe5f-3f5d-4af6-9841-ca55beab47f7.spm", size: 904455, sha256: "56ee63e14e8cb926c394242adc3ed7cc602644c3d33058cff2ce2959d52a6258" },
      lex: { path: "main-workspace/translations-models/0a9c0bc3-19a7-4b0a-9f9c-f8494a0e59f9.bin", size: 2768468, sha256: "3587f93c10c1d457f874c2ba7ff4d5e2686fdaf7f3fd179cfefeacab3c6990b9" },
    },
    quality: {
      version: "2.1",
      model: { path: "main-workspace/translations-models/db6b48bb-b563-4ea1-bbf4-b033fa9cc482.bin", size: 31561787, sha256: "184cb5cda528eeefc0f75f5d0035d787b71d74af135e3c5608d01ae02ecfb920" },
      vocab: { path: "main-workspace/translations-models/568807dd-9620-4c4d-a0b5-d651d64c0ab0.spm", size: 904455, sha256: "56ee63e14e8cb926c394242adc3ed7cc602644c3d33058cff2ce2959d52a6258" },
      lex: { path: "main-workspace/translations-models/e88cc45c-0e0b-45d3-a957-8d1ba3a9b5aa.bin", size: 2774540, sha256: "4d91839726b960e70b6d05c53d0cffd16262832b1c0e1ea99d66f412dcc6a239" },
    },
  },
  "ru-en": {
    fast: {
      version: "1.1",
      model: { path: "main-workspace/translations-models/466ccac8-f8c7-4fee-81ee-477a1f817f1c.bin", size: 17141051, sha256: "b1d85c13cfbb05e1d326dd6f0fb5ef270a2011b547450260f96567a93f446c94" },
      vocab: { path: "main-workspace/translations-models/40916383-0537-4869-992a-6606ee0cfb97.spm", size: 905257, sha256: "93bdc941b16e523695c319f74778bca9fd8b75a25ad75020cdc98aef74cdc0fc" },
      lex: { path: "main-workspace/translations-models/fe5156a8-ab98-4597-84c5-f1248eda4770.bin", size: 4483844, sha256: "f654693577505fd38b1f3d220cdd4ffffbb45afb900a60cf751f0724eadc74e0" },
    },
    quality: {
      version: "2.1",
      model: { path: "main-workspace/translations-models/20260901210056--9781ee2a-d15e-4fe8-893d-687193373fff--37b65106-c6cd-4ed2-a28e-3acd72725429.bin", size: 31561787, sha256: "aa0efa194b3dbd2da129ba0b8db8ef139126cb0914e57072f62061294746f1e2" },
      vocab: { path: "main-workspace/translations-models/20260901210058--222363ca-4a98-48a9-9162-65acdffc2572--ba370dc8-709d-42cd-b68c-83b912bd3e38.spm", size: 952371, sha256: "de8af5f87e231ee4016cec4bb482e6b584cb1ca34dcb624fc7b8398f25bb35df" },
      lex: { path: "main-workspace/translations-models/20260901210100--fd808a7b-0081-427d-83a5-7043bdd97a87--215ca362-0436-495d-b89d-542187b696cb.bin", size: 4397908, sha256: "c944e753f298bbdf6506388de7257fb48cbd12c83e2807e2c284fc323771895b" },
    },
  },
  "en-de": {
    fast: {
      version: "1.0",
      model: { path: "main-workspace/translations-models/8a830d1c-e167-4238-8473-4065c65c02d2.bin", size: 17140835, sha256: "b3e980d6602ab0bdfe8d9315cb5fc282a16bb1c8dccf38e70945c584551c4318" },
      vocab: { path: "main-workspace/translations-models/a5117ec6-0b87-4ae1-9c2e-5151de59af1d.spm", size: 784269, sha256: "417668f2ed297970febafb5b079a9d5ebc4ed0b3550ac8386d67a90473a09bd7" },
      lex: { path: "main-workspace/translations-models/db204e54-8565-4bba-aa52-1e857bcc68a5.bin", size: 3943644, sha256: "f03eb8245042feb7a5800815b8d0dc215d7a60691632405b65c461d250cedbe6" },
    },
    quality: {
      version: "2.1",
      model: { path: "main-workspace/translations-models/23db71e7-b6d9-45eb-a47d-0290d7d8ef63.bin", size: 31561787, sha256: "8df29d9494d19f47fd5d97c6a73474c6f657e9f81c1a607c431d02befdf3810f" },
      vocab: { path: "main-workspace/translations-models/261225ea-5a52-455b-981c-7d09c6e6da3c.spm", size: 810073, sha256: "69f730becafa48e3bb2c244eab66456877c08959a02f2bd5519b5a3088b62f9c" },
      lex: { path: "main-workspace/translations-models/bc072b1a-7749-43f7-9fe0-34a6dff10c4a.bin", size: 4347672, sha256: "7ed39f1cffbd68a27ddf05bbfe068de2060f1d7e69f1a20e27ae923551dd7393" },
    },
  },
  "de-en": {
    fast: {
      version: "1.0",
      model: { path: "main-workspace/translations-models/8e3df11a-c2fc-422a-bc2d-ae234dab44c9.bin", size: 17140837, sha256: "1980225d00dc5645491777accff5b3c9d20b92eff67a25135f1cf8fe2ed8fb8f" },
      vocab: { path: "main-workspace/translations-models/9fb51529-8473-4138-a9e0-0a588ab574f0.spm", size: 784269, sha256: "417668f2ed297970febafb5b079a9d5ebc4ed0b3550ac8386d67a90473a09bd7" },
      lex: { path: "main-workspace/translations-models/e2f7beb4-b45d-49da-b83e-ff421ad1268c.bin", size: 5047568, sha256: "2f7c0f7bbce97ae5b52454074a892ba7b7610fb98e3c5d341e4ca79f0850c4de" },
    },
    quality: {
      version: "2.0",
      model: { path: "main-workspace/translations-models/f44b1b1b-9df6-4ece-971e-0e5ce96fae54.bin", size: 31561787, sha256: "3e6f7c2c2425d10824797270b382bee718ff34af2cab9308841c82ca46dc6f20" },
      vocab: { path: "main-workspace/translations-models/8ad4d93e-21e6-4862-81d5-c1c3a7d0767b.spm", size: 810073, sha256: "69f730becafa48e3bb2c244eab66456877c08959a02f2bd5519b5a3088b62f9c" },
      lex: { path: "main-workspace/translations-models/d0e4efcb-6145-43db-a69e-568904cc2925.bin", size: 4945796, sha256: "113b98460468360cca68c042e1cddf49c4e1931cbb975ed04349c9a3bd607010" },
    },
  },
  "en-fr": {
    fast: {
      version: "1.0",
      model: { path: "main-workspace/translations-models/762a23ff-317e-4f0d-95ff-e9d95674a521.bin", size: 17140961, sha256: "0678019c4d74c8c81d2de17e3e58d3aba5f5eb48f5595d9240c17f69d30461de" },
      vocab: { path: "main-workspace/translations-models/808114a9-eff2-47c3-a981-b7119105c40c.spm", size: 831382, sha256: "4c84b95b62c930f0791466d73eb996841eef474c96d0c2f0e6c6d80640f2005a" },
      lex: { path: "main-workspace/translations-models/7178ceaa-3ae6-49cb-a7f0-a72bdded2d9b.bin", size: 7886500, sha256: "38fb44bad1fd5f1e6bfdcf15cc8baa09d61aad2a4f9c587914e24e7b5c25c32c" },
    },
    quality: {
      version: "2.0",
      model: { path: "main-workspace/translations-models/e0d7f3ee-163a-4b0a-8e44-8b208b39477d.bin", size: 31561787, sha256: "6322e296d4fecfe395a8d5723da4ec37ecbe6d7613bb1dfcf4b28e2a47498b68" },
      vocab: { path: "main-workspace/translations-models/c7c1bcf3-71f6-425a-a6ed-403bd9a0a759.spm", size: 814404, sha256: "783abf3abe075afdf8d85d233994bef2c3a064e935ab1bed946820aff6ac002a" },
      lex: { path: "main-workspace/translations-models/293d1823-ff05-48c9-837b-cff8fd33f197.bin", size: 4372936, sha256: "2585ed98d3af0bc949865aedeb390493d591f56870814376e73e4144c41ed059" },
    },
  },
  "fr-en": {
    fast: {
      version: "1.0",
      model: { path: "main-workspace/translations-models/e8e44aae-f20c-48c7-89c8-dade397a5858.bin", size: 17140961, sha256: "185f76d24c2d400fe4ea0cb2487df77722641b97a3ef10633872e8a7fdf40e09" },
      vocab: { path: "main-workspace/translations-models/3096e2ad-89fe-4f9b-aac7-57f011bd4c49.spm", size: 831382, sha256: "4c84b95b62c930f0791466d73eb996841eef474c96d0c2f0e6c6d80640f2005a" },
      lex: { path: "main-workspace/translations-models/75287f2c-8f15-4045-a435-ec1b9394d973.bin", size: 8818768, sha256: "3148abf21ea98a4d69d0e4504e0d68a6c060204a9b9a39b76855aee1d5b2c8ea" },
    },
    quality: {
      version: "2.0",
      model: { path: "main-workspace/translations-models/8ef78b1c-df6c-49fc-8cae-cf8c0c2a6630.bin", size: 31561787, sha256: "15f997bc0d13808b0b0fbd0786e684a3c8a52adcd8071844b76123fdacbf2b90" },
      vocab: { path: "main-workspace/translations-models/11ecb9da-60dd-4b39-aa12-27883099294b.spm", size: 814404, sha256: "783abf3abe075afdf8d85d233994bef2c3a064e935ab1bed946820aff6ac002a" },
      lex: { path: "main-workspace/translations-models/c4d99496-81bf-480f-b0bb-3aebacdcbe8e.bin", size: 4824120, sha256: "87c6752ea908f5f0347c10ac0cf7d80d9c2f4f20c81c90168f3e8230b56d4440" },
    },
  },
  "en-ro": {
    fast: {
      version: "1.0",
      model: { path: "main-workspace/translations-models/f12620b2-d705-4d7a-82e0-e16f0aa29d74.bin", size: 17141051, sha256: "aa98c415e5beb1c5ee2f7d2508a3bbba949be223d7d9e5e1788ad0ae8598dda5" },
      vocab: { path: "main-workspace/translations-models/41f055b0-76a8-4dae-a18c-44d8c1293bf0.spm", size: 801522, sha256: "d89eedf6cbbcb30d7ed4b0b092189196ac2b010ec0c3ede33a6676b17ea1c95e" },
      lex: { path: "main-workspace/translations-models/0b9db082-327d-4ab0-bad6-17e7631ec163.bin", size: 3739880, sha256: "508bce64a8bc906a99043ad2f4855b4662e06f8827c1c6a75ab83181b4f17f81" },
    },
  },
  "ro-en": {
    fast: {
      version: "1.0",
      model: { path: "main-workspace/translations-models/5e717d94-7c4e-4fd6-af34-63e3c29682af.bin", size: 17141051, sha256: "e7542557fc6dbafacddae7b48e67fcdb07bd67b3fb55a76139edf366eca5dbdb" },
      vocab: { path: "main-workspace/translations-models/6cfea415-f0ff-47d7-ac93-5450bc92f0aa.spm", size: 800832, sha256: "2a690fbcd1b79bc9b99c43d582252720e0900245c82ecc813c8eb05cf063fd0c" },
      lex: { path: "main-workspace/translations-models/6661bfc3-fd0e-47ae-ab65-4c19adaa5ab0.bin", size: 4691708, sha256: "d242745eadff6f345784fccf1d58046061501b28c8190ba5912a9da5f056cd2f" },
    },
  },
  "en-es": {
    fast: {
      version: "1.0",
      model: { path: "main-workspace/translations-models/50fbae09-5219-4393-ad75-28b23f44a17d.bin", size: 17140755, sha256: "fa7460037a3163e03fe1d23602f964bff2331da6ee813637e092ddf37156ef53" },
      vocab: { path: "main-workspace/translations-models/e9c774ba-69ff-4951-8783-895aeeb05439.spm", size: 825463, sha256: "909b1eea1face0d7f90a474fe29a8c0fef8d104b6e41e65616f864c964ba8845" },
      lex: { path: "main-workspace/translations-models/d2d8de5b-b41e-4eb0-b978-dd48725e3e77.bin", size: 3347104, sha256: "3a113d713dec3cf1d12bba5b138ae616e28bba4bbc7fe7fd39ba145e26b86d7f" },
    },
    quality: {
      version: "2.1",
      model: { path: "main-workspace/translations-models/a4ba0e94-16de-4058-9a44-5bbbbb3c8640.bin", size: 31561787, sha256: "3b1c399511c01c84c36fae5c0524df44096288efdc8236e182b5c97d7ad2244c" },
      vocab: { path: "main-workspace/translations-models/170634fd-511a-4a28-b723-0a1025c67feb.spm", size: 816054, sha256: "5ae254fa9b15aa182e70fd2a6186b1333c63a29a48043a9224c6aa4fcac058ad" },
      lex: { path: "main-workspace/translations-models/1834a61e-0331-4c4a-bbc0-dda02afa8188.bin", size: 4198436, sha256: "7d51237c0a07027dcd61643cfbbb0f8c48597d19907ef53d2cae9d6bec2cf25c" },
    },
  },
  "es-en": {
    fast: {
      version: "1.0",
      model: { path: "main-workspace/translations-models/9ee26e91-9b52-44ba-8d30-c0230dd587b2.bin", size: 17140755, sha256: "4b6b7f451094aaa447d012658af158ffc708fc8842dde2f871a58404f5457fe0" },
      vocab: { path: "main-workspace/translations-models/cab5e093-7b55-47ea-a247-9747cc0109e3.spm", size: 825463, sha256: "909b1eea1face0d7f90a474fe29a8c0fef8d104b6e41e65616f864c964ba8845" },
      lex: { path: "main-workspace/translations-models/54c5d8e2-3900-4a31-860e-8a18f7d028b5.bin", size: 3860888, sha256: "f11a2c23ef85ab1fee1c412b908d69bc20d66fd59faa8f7da5a5f0347eddf969" },
    },
    quality: {
      version: "2.0",
      model: { path: "main-workspace/translations-models/d7256ea9-7731-4f15-866c-62998eef93b9.bin", size: 31561787, sha256: "4aed7734152ae0045d1a69ae49c86cfda18f53c61f90e95e1d1de1c7c7c3b033" },
      vocab: { path: "main-workspace/translations-models/8695cc3d-7897-4c29-808b-bc983a93d1cd.spm", size: 816054, sha256: "5ae254fa9b15aa182e70fd2a6186b1333c63a29a48043a9224c6aa4fcac058ad" },
      lex: { path: "main-workspace/translations-models/a55a9cf2-8a8c-4942-a528-91e93d081746.bin", size: 4636248, sha256: "e2610211d3b9577d012638fe7e7e74ed7b4b708ce96b9e792e67c282a6492daa" },
    },
  },
  "en-it": {
    fast: {
      version: "1.0",
      model: { path: "main-workspace/translations-models/efb14526-aff4-4826-8cf6-12e2bc44ac7d.bin", size: 17140899, sha256: "3d7bbc4d7977e10b35f53faa79f5d5de8211f4f04baed9e7cd9dee1dcceda917" },
      vocab: { path: "main-workspace/translations-models/8d28b170-7607-4834-a548-2a1244f35576.spm", size: 812781, sha256: "603f3349657c3deb9736a0c567452d102a5a03c377dfdf1d32c428608f2cff1b" },
      lex: { path: "main-workspace/translations-models/d683f5a2-7a75-444c-a581-22b3c3cfaecb.bin", size: 4495004, sha256: "351ea80fb9f366f07533c7c4836248e72d9d4aa4eb7a05b5d74891a7abb4208c" },
    },
    quality: {
      version: "2.1",
      model: { path: "main-workspace/translations-models/29ae0d70-5e37-49e8-8da6-3e2c58da61d1.bin", size: 31561787, sha256: "248f47568788ecc351da7e5e07064d4153b4f71e011364ae2c931ffeec4d1cc2" },
      vocab: { path: "main-workspace/translations-models/d9d5ffa9-b919-4491-9ab6-3dec34459768.spm", size: 812724, sha256: "3ef0211d4ae6db21440892f180f2019fe2bfc110a330ffa9d2eca9665e4f2bc5" },
      lex: { path: "main-workspace/translations-models/3730ff60-2291-4c87-888d-2dc4593b20db.bin", size: 4133192, sha256: "8b21914804625b2777dae7fdb636eb78f02a3eb8b7bceaa50f29ac740961da93" },
    },
  },
  "it-en": {
    fast: {
      version: "1.0",
      model: { path: "main-workspace/translations-models/1cf6a2f6-f430-4119-98d5-1ec0617beb0f.bin", size: 17140899, sha256: "7dfdf189146d9353fdea264b9e4c8ac36441c770dc4353a8380b64e589dc035b" },
      vocab: { path: "main-workspace/translations-models/fbc18b06-35c1-47fa-b2db-5b792366471b.spm", size: 812781, sha256: "603f3349657c3deb9736a0c567452d102a5a03c377dfdf1d32c428608f2cff1b" },
      lex: { path: "main-workspace/translations-models/b38e032b-1b1a-4899-a0e5-80ef69a06814.bin", size: 4977500, sha256: "e30ec549bd0da9ac42cccdcd3806d3be84d485f7fd329f90f6e40ee027e841d9" },
    },
    quality: {
      version: "2.0",
      model: { path: "main-workspace/translations-models/a6e3de84-6612-4546-a4ef-b658ee23ca08.bin", size: 31561787, sha256: "21b70978ce2f3b4da7a06b5de86a09abe3acd30b9eee1b2ebb3582b9bad790bf" },
      vocab: { path: "main-workspace/translations-models/51b5a437-9daa-481e-a9bc-311f2b3f490c.spm", size: 812724, sha256: "3ef0211d4ae6db21440892f180f2019fe2bfc110a330ffa9d2eca9665e4f2bc5" },
      lex: { path: "main-workspace/translations-models/122ac310-0f7b-40d5-b49d-bcee81077c85.bin", size: 4713616, sha256: "0700d6d70b30490e68ff9deca0b45b80310745b491855bde3a13e1692d0cbce1" },
    },
  },
  "en-pt": {
    fast: {
      version: "1.0",
      model: { path: "main-workspace/translations-models/b268bf87-94b6-4893-9da1-c4e75284ace7.bin", size: 17140899, sha256: "8fb05a27509bea3f67d2f59506485584d5cdbdcafa82b251576c27e91bd7011e" },
      vocab: { path: "main-workspace/translations-models/745bff57-f929-41d9-8f0f-913513cfd334.spm", size: 817234, sha256: "2326a27577b5ffa0b822c55fe850986961728097521de35fcc186f7d6dce72d4" },
      lex: { path: "main-workspace/translations-models/be3a2e24-b12e-4c0e-b07a-c7b0ba6ab421.bin", size: 4345620, sha256: "dd0e64865277f0a1cf15a26a5b50e9e0570235afd8dab7c5e0249ad7057531d6" },
    },
    quality: {
      version: "2.1",
      model: { path: "main-workspace/translations-models/357d1004-e004-4f93-bbb5-b6b90641e9b4.bin", size: 31561787, sha256: "07892fd2544ee79dcb643615d8f2debb9793fae16842e87c328e27a3dd26a770" },
      vocab: { path: "main-workspace/translations-models/e5688e52-a5c1-458b-9dbb-459fdcec0b7d.spm", size: 816726, sha256: "d9f46182823d5bbc84201252b2dfcac28f63e561f0ec827ed858f241864c9def" },
      lex: { path: "main-workspace/translations-models/c4192576-e76a-4edc-9346-1f90af10f6ae.bin", size: 3970340, sha256: "ccb4c31c9e1899d77a200e71a86958e6ef6c8649627d0bbf3f873b57d9f236bd" },
    },
  },
  "pt-en": {
    fast: {
      version: "1.0",
      model: { path: "main-workspace/translations-models/dc4327ec-9ebc-4c12-8037-48cd30f3076d.bin", size: 17140899, sha256: "b4a1fd101f59ca258bfb051a3a4e5762497b9f91d7e74f28b7a2d68dc075f8fa" },
      vocab: { path: "main-workspace/translations-models/75fa56af-540e-4a56-8a9f-1317ae7a9c61.spm", size: 817234, sha256: "2326a27577b5ffa0b822c55fe850986961728097521de35fcc186f7d6dce72d4" },
      lex: { path: "main-workspace/translations-models/013e0ebf-3d6b-4723-b83e-0e00ed29477f.bin", size: 4801740, sha256: "702d9b09fbc020168998bb81afc927e74262f5a1455e9b443608a5d8efa4b52d" },
    },
    quality: {
      version: "2.0",
      model: { path: "main-workspace/translations-models/6a2cb71f-cf08-431a-a4a2-22e450750408.bin", size: 31561787, sha256: "7b854f1ec5a485dd33efd7c1bc01dd7d5a57f566957c5e47722af333f0ce9157" },
      vocab: { path: "main-workspace/translations-models/9f79e7dc-18ca-4ee7-ad79-2935e46b7d9a.spm", size: 816726, sha256: "d9f46182823d5bbc84201252b2dfcac28f63e561f0ec827ed858f241864c9def" },
      lex: { path: "main-workspace/translations-models/3a6531f9-2ab9-4164-852e-29d5242ceeaa.bin", size: 4634492, sha256: "2685d8b6530be92a4db4cc61f15a097eb114552be15cb6c1699e9d2d99d24470" },
    },
  },
  "en-uk": {
    fast: {
      version: "1.0a2",
      model: { path: "main-workspace/translations-models/5352b083-db81-4fc7-8066-cf4b3fe8678a.bin", size: 17141051, sha256: "66d2bc90cf1079743afb8c71e95182007c884c8f8a511685c1d47edda4a3e8af" },
      vocab: { path: "main-workspace/translations-models/c5f06e9d-8215-44af-817c-fe2d94b402ae.spm", size: 885736, sha256: "330fe40da410c7a41fcbf6aa98a2e619600b235b278c186c0f04c8ad1c2fbb7d" },
      lex: { path: "main-workspace/translations-models/697cb1b3-b441-442c-b4f1-b792587f0c1a.bin", size: 2822044, sha256: "8f63978540e82a2cae89101cab9a35e7ea0abd3de1fe234b2f769ed378b894f9" },
    },
    quality: {
      version: "2.2",
      model: { path: "main-workspace/translations-models/6c69578a-1f77-44ce-993d-4d37c81e081e.bin", size: 31561787, sha256: "ed8bb4a811e1c45a259e91052080d25e5c8b4e2df0e59cb1521c04a57855ef97" },
      vocab: { path: "main-workspace/translations-models/ffea5811-fcfe-486e-8812-6284bd33ee3a.spm", size: 922077, sha256: "4dd6a91feff71e745395dcc0d52f885848ca0d843d5f70628ca51b3be1b70b45" },
      lex: { path: "main-workspace/translations-models/e7b2fd05-abf2-4e30-a612-59bce8a6702c.bin", size: 3054364, sha256: "dbfd4f8dc95da9c575164f7fc95ef00a2fb5f7d9f51b656559f99eeebdb57c87" },
    },
  },
  "uk-en": {
    fast: {
      version: "1.1",
      model: { path: "main-workspace/translations-models/31e03e41-af47-4de2-9420-f6fd206e0114.bin", size: 17141051, sha256: "2e7b8bc9d2569d8b4ae244e964cdc343a0aa3735cc83ecb664be84a37cb45f48" },
      vocab: { path: "main-workspace/translations-models/3155c3f0-b486-40f3-bfdd-1b3b734cc171.spm", size: 886410, sha256: "8b51480dfc4ca2d7a08d2bfdaa9e57353ca97e6cf3d5f9aba4c0179d3665bfc0" },
      lex: { path: "main-workspace/translations-models/3e01a41b-9384-4bfc-98b9-031df4f9ee5e.bin", size: 3914120, sha256: "32b5e0df493671a223cb5cb32430181cbb7fe6b5562c91dbc3d35410d37e5ff6" },
    },
  },
  "en-pl": {
    fast: {
      version: "1.0",
      model: { path: "main-workspace/translations-models/62448fcb-464a-474b-b56a-37686dfe80bf.bin", size: 17140899, sha256: "60d45f43a5ac869a80f899751d2d1f0f456da9815d26db70e4d2e0fd18ed4a8f" },
      vocab: { path: "main-workspace/translations-models/e1fa6366-7675-4d1f-992b-5b1d88b9cb4d.spm", size: 822587, sha256: "a1d27e6f5c0d29f406364ebf0382949d1c0affc750cec4380f3173150552f43e" },
      lex: { path: "main-workspace/translations-models/6b14f949-6e9e-44ff-80e5-815a07615a37.bin", size: 3642112, sha256: "409fbf5856cec372dffe0a3aa3c89462e2efbd783557272af84800a67195c38c" },
    },
    quality: {
      version: "2.1",
      model: { path: "main-workspace/translations-models/640bd7ef-a977-417f-903c-00b5217cb7de.bin", size: 31561787, sha256: "b0b59716bcc8f46b8dc6ab5c32a2732acaad42a5a6d9ae9b472526a1bb0d71d4" },
      vocab: { path: "main-workspace/translations-models/dd8a3019-bd2f-405e-b95d-0cce7a29be2d.spm", size: 821612, sha256: "2000f182efa8ce5f69bc3f9e574666b5bc2c0af684eedd32f69d15aa9021ea85" },
      lex: { path: "main-workspace/translations-models/12451e17-4901-4327-b78d-903e9ff7529d.bin", size: 3540052, sha256: "d7d7b364673f633763c9f8f2e8ee9c7a184e92f4086e8b84abe870a2a8dbe5d5" },
    },
  },
  "pl-en": {
    fast: {
      version: "1.0",
      model: { path: "main-workspace/translations-models/b26a428b-a136-469d-91dd-9389f72c053e.bin", size: 17140899, sha256: "172a5f1d44bf8dd6a6eec3868b13b33ce265f3530e898fe11a80b739b821726e" },
      vocab: { path: "main-workspace/translations-models/98b6b745-b695-4543-95d8-adf1996095ce.spm", size: 822587, sha256: "a1d27e6f5c0d29f406364ebf0382949d1c0affc750cec4380f3173150552f43e" },
      lex: { path: "main-workspace/translations-models/ce258bcd-2f27-42c4-8f46-4ccaac1158ae.bin", size: 4898024, sha256: "863afade0ba058fb0173fedef3d1fb14d0dcabc24c3b4584cb1fed8f84d6d879" },
    },
    quality: {
      version: "2.0",
      model: { path: "main-workspace/translations-models/dd8a7ab8-b12f-4ad4-8827-0922510df232.bin", size: 31561787, sha256: "06dbab3baa3bbceab746bc6a3bba807878f38536382c03acddf59d3edf3b5d94" },
      vocab: { path: "main-workspace/translations-models/47b0f4cd-7d3c-4cf5-b7b4-0aecfbdc51f6.spm", size: 821612, sha256: "2000f182efa8ce5f69bc3f9e574666b5bc2c0af684eedd32f69d15aa9021ea85" },
      lex: { path: "main-workspace/translations-models/9a072be8-d900-4062-a2ab-c53c8eb8e619.bin", size: 4964208, sha256: "b295dfefa7022a62e105276e8c39fdfd67bffe588f4fd78583edd4e04ee0cb3b" },
    },
  },
  "en-nl": {
    fast: {
      version: "1.0",
      model: { path: "main-workspace/translations-models/668ec699-5377-452e-89b9-7195d58f0047.bin", size: 17140899, sha256: "906690a58a0d72aff28bd4b941cbd0984d1e0a62958c0b21aebae378a656d822" },
      vocab: { path: "main-workspace/translations-models/18a0a000-37d5-45df-8952-6c19e0e65458.spm", size: 807541, sha256: "43ba3922c3bba2b76ca2e2124837c96518b0e31300b7d6d5ccce55ee10d86393" },
      lex: { path: "main-workspace/translations-models/3055493f-e59d-41f8-a681-823e3ab5ef8d.bin", size: 4494892, sha256: "f780a6d74af4b141f551dcc0da56bab44a05a90ef53d63381269710f35eaa41b" },
    },
    quality: {
      version: "2.1",
      model: { path: "main-workspace/translations-models/f0f9326d-b77a-4c9f-92ac-2c9bc62e16bc.bin", size: 31561787, sha256: "7e8402da61972dc2fdcf7147c7f1e12f7916a6d9349514ee7a731288357575a9" },
      vocab: { path: "main-workspace/translations-models/aea15ce7-3431-4186-b922-29b3f5d687ee.spm", size: 807708, sha256: "c09588ca5662b230ed65bd39a07f58d9f7dd21c3a19e4aeb1bff39bf3b297c56" },
      lex: { path: "main-workspace/translations-models/c1f02d64-5e29-4181-b85a-0f70a9ac1c70.bin", size: 4030624, sha256: "bb4922718f8ca6d746ad090c0a88110a664dc050ee3f311bce33698b4e1679e9" },
    },
  },
  "nl-en": {
    fast: {
      version: "1.0",
      model: { path: "main-workspace/translations-models/1db60932-8656-41a8-a00f-191eb925cef8.bin", size: 17140899, sha256: "187f9c8f1ffbcc8ecf0724b608ffed9f15bde262b9de5c4754f8d763b585969d" },
      vocab: { path: "main-workspace/translations-models/e16e52fe-1c21-48ab-9b7f-af1183a99d1a.spm", size: 807730, sha256: "48a6331cb8a69d21dd24c6c2a15de44a07bcfd4a4470eaf4616849d77945f6b9" },
      lex: { path: "main-workspace/translations-models/eeba1c98-e44a-4d97-8b5c-44c0a56edc3c.bin", size: 4940304, sha256: "15c473e6e5aef1fa3fe5cc804844e19a2c671d2e39169dcbc06f456ca4f9b2c0" },
    },
    quality: {
      version: "2.0",
      model: { path: "main-workspace/translations-models/71841772-36c8-483a-a3a2-4564aa55aa7d.bin", size: 31561787, sha256: "ff987741ff15a5d94fff16cbef28f2b0a85a6e9547d982fad60ac09d16d11270" },
      vocab: { path: "main-workspace/translations-models/fdbc9d1b-0246-4405-a57f-28fd41b734f7.spm", size: 807708, sha256: "c09588ca5662b230ed65bd39a07f58d9f7dd21c3a19e4aeb1bff39bf3b297c56" },
      lex: { path: "main-workspace/translations-models/42bce52f-f0bf-4771-82d9-507af6aed9db.bin", size: 4862412, sha256: "811ac8f9dcbd12706e2d73a7057a7bbe6b9f0607d15170ffe9439977e8229b41" },
    },
  },
  "en-cs": {
    fast: {
      version: "1.0",
      model: { path: "main-workspace/translations-models/c8e32704-84e6-4fc5-9870-34b55e557f58.bin", size: 17141051, sha256: "12ad256d589abf3ec351957c1749d7915c06a28debab0370b7a47a6b4bb19633" },
      vocab: { path: "main-workspace/translations-models/fbdce1e6-1431-4a23-bde9-c1f59a020669.spm", size: 800256, sha256: "3c894bbd9e75de0966ab9fe5a427178817216d1d07aa7fe27b9cb7dbb666d5ef" },
      lex: { path: "main-workspace/translations-models/153fe7cc-4068-4ceb-8f50-e4283bf178bd.bin", size: 3547520, sha256: "f34042e1446f1b892b2846eff4e96ef2554067d9f8af495036254a1f64a7c058" },
    },
    quality: {
      version: "2.0",
      model: { path: "main-workspace/translations-models/6dc79644-4994-4816-8d12-418b11df69ff.bin", size: 31561787, sha256: "1d7855f91c3e2b8ef79fbea62707d46ceb8a1ad01834ef6dd500f32a7006cc2c" },
      vocab: { path: "main-workspace/translations-models/008ef5e3-4ba0-4d97-9dd6-5898c7348e28.spm", size: 815154, sha256: "ee4b8ce15c8e1237c5f7a2d04741341beb0a5d5c09820f7ec08f13ee2b212755" },
      lex: { path: "main-workspace/translations-models/0b6ddbc2-b4cc-45a9-b2db-fe9369ad2064.bin", size: 3572436, sha256: "699b9b59fe3acbcddf831380024b2e139f2cbe225dce96d59ade2b159318f58b" },
    },
  },
  "cs-en": {
    fast: {
      version: "1.0",
      model: { path: "main-workspace/translations-models/a8898155-dae0-443b-9066-1b77c0ad6656.bin", size: 17141051, sha256: "4ee5b7906f90ad2407232c077581a247b41ac3886d785be82c5d3657433106ae" },
      vocab: { path: "main-workspace/translations-models/52a0f5ad-c3ae-4ab7-b615-3785e71c4805.spm", size: 799978, sha256: "89c4f6f5cadbc72b25b30079fabf655b897a1bbeaf3eb8adf95d469e10ece265" },
      lex: { path: "main-workspace/translations-models/c5a74df9-e6df-421e-8241-f9106239dbdd.bin", size: 4839160, sha256: "4c302fa188e65ddc55d8191a632e08f66dde7a060cc93df55ef83f0629548385" },
    },
    quality: {
      version: "2.0",
      model: { path: "main-workspace/translations-models/23af171d-0de1-4d96-a495-c9aa5a0b503d.bin", size: 31561787, sha256: "c815273b31074492eaab0ccd78d33d7ac16f94088707ab2492abaedcb9ee0b75" },
      vocab: { path: "main-workspace/translations-models/862ea69e-6c5e-4a6f-91a4-16d797f8c8aa.spm", size: 815154, sha256: "ee4b8ce15c8e1237c5f7a2d04741341beb0a5d5c09820f7ec08f13ee2b212755" },
      lex: { path: "main-workspace/translations-models/5041825d-9867-42aa-a7ed-633b23912956.bin", size: 4990588, sha256: "eba6bd9575251525f1941640ea0b6527a06e72a46421579eafea04d635ee20a8" },
    },
  },
  "en-tr": {
    fast: {
      version: "1.0",
      model: { path: "main-workspace/translations-models/f48948a5-06b1-465b-a0dc-ea1a1a52323d.bin", size: 17141051, sha256: "ea3cd4ee09de190df265c78d84260e277a9a8a3ddff05eb55d72afe7fc0fdbf4" },
      vocab: { path: "main-workspace/translations-models/462a6fc1-0f2d-4b61-ae3f-147bd9f9d588.spm", size: 798793, sha256: "a220363d60391f7ce3df8ec9785424dbc00c24d5786d1a4308cf8ca3ed3385c2" },
      lex: { path: "main-workspace/translations-models/ed96fb89-d560-415b-9391-e5dc8edd13fa.bin", size: 3261300, sha256: "3aba0be842bd4c192659c781e6fdce8eb9b2b1fff29a40d22f75da369d59f46f" },
    },
  },
  "tr-en": {
    fast: {
      version: "1.0",
      model: { path: "main-workspace/translations-models/553d0a23-6940-49f5-8b2e-155b08897db7.bin", size: 17140836, sha256: "bd18594ac5a7f1d9997e7ea5bd80272082219cf8b1ce604766e4f207eb86abbf" },
      vocab: { path: "main-workspace/translations-models/b99302c1-af69-4781-930f-d8dec82b8ec9.spm", size: 811353, sha256: "ed328e589a3ccd70fd3ce7773fc3c01d8b7b18c687464cacf17fd40a8c0daadd" },
      lex: { path: "main-workspace/translations-models/0c8e7a90-9172-4987-aab2-ed027e0ff3aa.bin", size: 4662492, sha256: "d3374ab5267a73ee1aa1d926a298bd349426835f40856991ee959bc5cd4f9fce" },
    },
  },
  "en-bg": {
    fast: {
      version: "1.0",
      model: { path: "main-workspace/translations-models/23faa0b3-fa97-4e8a-a1db-28b8f2f48ea8.bin", size: 17140899, sha256: "02715a7a81a610a37439d4f788a6f3efcc1ecb39618bc4184442a39378907dfe" },
      vocab: { path: "main-workspace/translations-models/394361e9-26df-46d9-b092-91952b70350b.spm", size: 919745, sha256: "b14e44beb653db924c826e1696bcfab23ca9fd3e479baf8bea67d0be77432192" },
      lex: { path: "main-workspace/translations-models/793ae4c6-6689-40c6-ac76-dea8afac39b6.bin", size: 5607608, sha256: "0f9b794b6f8a9c4b5b781fde49391852b398184b730f89a09428cf562e8bede6" },
    },
    quality: {
      version: "2.0",
      model: { path: "main-workspace/translations-models/d6370002-bed8-4add-bf86-50f1ab67e6d6.bin", size: 31561787, sha256: "e2b30db98ac6706efc893067a74e51f36f015a8f820fe8a4f0f5052fa6a22f30" },
      vocab: { path: "main-workspace/translations-models/a8ce512a-c98e-4ec3-83f4-10b1b91c75c2.spm", size: 922482, sha256: "4bafad5fcc0e771ed82233d1e99d69dcb96487b430702f7e688615c8a61f3df4" },
      lex: { path: "main-workspace/translations-models/934075f0-9235-4921-964c-3de9d19d904b.bin", size: 3075948, sha256: "93d4ca4412db269cc4164cbfa04c08edd0f65690c8264d6215a0522d4a13ec1a" },
    },
  },
  "bg-en": {
    fast: {
      version: "1.0",
      model: { path: "main-workspace/translations-models/7f0b6e9a-fa0f-44db-b5f2-337d76a22d8c.bin", size: 17140899, sha256: "71900847a98cf66bd1d05eaafc23a794c8c1285fb3f0e2ecd2849e6f81c79d53" },
      vocab: { path: "main-workspace/translations-models/6471c3e7-0c49-4615-93f0-6d7c1482f895.spm", size: 920621, sha256: "24ce87ba39216714f222ca6a105f30b1863a7ef8b58c9fafdc7a66184e9813a5" },
      lex: { path: "main-workspace/translations-models/dc0f48bb-af79-4b7b-96ee-048fea3d21e0.bin", size: 6182512, sha256: "71e8d040a2f63705bec232cd186f32e9f9a78e7968216516c4535589f6a828f9" },
    },
    quality: {
      version: "2.0",
      model: { path: "main-workspace/translations-models/97fce537-11f0-4af5-a558-c314c9d25d09.bin", size: 31561787, sha256: "78f7e6e1435cc2d4a29cf597f493187fe29ddb9ce9d3766c287e2e6d37052d01" },
      vocab: { path: "main-workspace/translations-models/747b9ae8-c42c-41a5-913c-704fde180308.spm", size: 922482, sha256: "4bafad5fcc0e771ed82233d1e99d69dcb96487b430702f7e688615c8a61f3df4" },
      lex: { path: "main-workspace/translations-models/bb8b98f9-8067-442f-ae1c-d21a7182bc4d.bin", size: 4355920, sha256: "e661dfdd88aa9ff9606f237a60c910d97c2e710960199589579f628c5d8aa899" },
    },
  },
  "en-hu": {
    fast: {
      version: "1.0a2",
      model: { path: "main-workspace/translations-models/ad0762f6-ae4e-4954-943c-f77b451715ce.bin", size: 17141051, sha256: "b1415cd46ba3c45b46570af2fcce243452267b39dfc7116cfd04fd999a8ea73f" },
      vocab: { path: "main-workspace/translations-models/53c61b51-af87-48e4-bffe-5ef8b1a12f51.spm", size: 806121, sha256: "2eee837cfdcc45c091d025f585d3fcdb293db7794e316b38a0aeff8c47a659e0" },
      lex: { path: "main-workspace/translations-models/8e1d2da6-c78c-4fc7-b419-d1ab87db18c4.bin", size: 3224912, sha256: "f4c1f6bf21528abe99a24081b61dc726a8ba7c6e6105efe09397a0b8df0499d1" },
    },
    quality: {
      version: "2.1",
      model: { path: "main-workspace/translations-models/20260831143551--daed5bc9-2f4d-42c9-9762-4fbedec7ca80--a6957748-3ebd-4d43-82c0-ab7e7ad3e67d.bin", size: 31561787, sha256: "0c42f56edca74b3f732a74c64553c47d0005b50cf095f43024601985fab5d461" },
      vocab: { path: "main-workspace/translations-models/20260831143546--2ab0221b-e8b4-4784-a6bd-ee4ae4344c35--d6f29656-f614-49c1-ad8d-75076a588832.spm", size: 832855, sha256: "8c3038afc15c5a3f7bb3c6fc4c4962907632b6f6d0ce7444974504bef19ef57b" },
      lex: { path: "main-workspace/translations-models/20260831143554--213b291c-d628-4fed-a285-0331287508ef--ed861d94-a183-4994-9db7-32eb890e797d.bin", size: 3419024, sha256: "b1c9763567bfa24082fee43a9c4cc05b8ceada949fa52f6686b11f70ce481238" },
    },
  },
  "hu-en": {
    fast: {
      version: "1.0",
      model: { path: "main-workspace/translations-models/38508025-9089-4c59-bedd-26f2ac0fbc13.bin", size: 17140899, sha256: "518356dbb0c071739318601963a87580fb41732652f52bd3635246330c186d9e" },
      vocab: { path: "main-workspace/translations-models/42b6df14-fdf1-4b3f-afc1-c961941a6695.spm", size: 820746, sha256: "0db772702235b02d1f29abafb7a49ed77e54c60245b3a46e90716e74263aedd6" },
      lex: { path: "main-workspace/translations-models/c6506124-8f60-44c6-b53d-c4840f1c0695.bin", size: 5162428, sha256: "fff56b2501258ec4c46a8fc715caee7aeb15d853f859cdfacd3ef9903ed2fff1" },
    },
    quality: {
      version: "2.1",
      model: { path: "main-workspace/translations-models/20260831143505--c63620be-c458-447d-8b75-1058b05837e9--1d4991e8-28d8-461e-bd3c-113346031961.bin", size: 31561787, sha256: "477d9ff69eaaf692e9c87b5bad681748f56da2f81b0dd393665c90f5d6f7d55e" },
      vocab: { path: "main-workspace/translations-models/20260831143459--515afde6-549a-4d16-832b-8175323fa6aa--125e236b-decd-4454-b58c-6003fdcf2c09.spm", size: 832895, sha256: "77f61965a24b93eef9805d32049791b05fdc351ec4b3dfb938995f947390149c" },
      lex: { path: "main-workspace/translations-models/20260831143508--2f3354f5-989b-496a-8d6b-96d9271675d6--33a0d936-739f-4b6b-a9a0-21d998639efd.bin", size: 4847184, sha256: "9d701f7b9c7472ff0a02154983d67136ef50052b5955fbf32ced0eb8377d235c" },
    },
  },
  "en-el": {
    fast: {
      version: "1.0",
      model: { path: "main-workspace/translations-models/26dead91-e46c-442c-85d0-a6fe13fad55a.bin", size: 17141051, sha256: "724b358d399c6b23444de36d76e9e2630c7024c29d9e617323b820a11631535a" },
      vocab: { path: "main-workspace/translations-models/79a76f88-a4c4-4b1d-b726-15c6a60bebcc.spm", size: 896168, sha256: "0ffc5569d7f400f03539c5fc3e28ff35f1d0381eba0ec866c44aef0c26f3ce5e" },
      lex: { path: "main-workspace/translations-models/73568803-85e3-423a-8fb8-7f755a6ffed2.bin", size: 2856724, sha256: "c2acd9241eb8a1e5b13a43efa5723628839d6e3b3dc7b93e2f20990a6ab81e24" },
    },
  },
  "el-en": {
    fast: {
      version: "1.1",
      model: { path: "main-workspace/translations-models/027aaa60-3ef8-437d-a9d2-fb6b801e72a4.bin", size: 17141051, sha256: "0a43c3716156061494d995d0c88113e789f8d919e0c88a15bc1ad360e0482a8c" },
      vocab: { path: "main-workspace/translations-models/423d004f-9f48-46a0-b320-1d8456cbdc63.spm", size: 894960, sha256: "e1a1298cc2cf3968f3d7cc3b36bc463a4e1bf154272e8fb2f15142b54edc4349" },
      lex: { path: "main-workspace/translations-models/2a3b9057-540f-480b-934f-60e0833f0b87.bin", size: 4295860, sha256: "2c969b069b3d230feddd17db2d74eb658a9b33b960d2d40adbca5496c9784e85" },
    },
  },
  "en-sv": {
    fast: {
      version: "1.0",
      model: { path: "main-workspace/translations-models/15a011f5-97aa-4153-acdb-b3235bb27e77.bin", size: 17141051, sha256: "65ea0db8e658435846f297384face62dbf1804cfc92de8388b0e368e6ecc25a7" },
      vocab: { path: "main-workspace/translations-models/080a36dd-80d7-442e-a682-ffc7c581b979.spm", size: 793868, sha256: "ff7e366ff4228107e58d76ca348e7dea2eb325452363d68e0047e97fb483e40e" },
      lex: { path: "main-workspace/translations-models/8ef77dbe-f4c7-40ac-ba1c-7bc13492b853.bin", size: 3948180, sha256: "5761c39887a0e0cd3dd38d22cadc31cecd2a43b0514c4bba96b426736e7fd72d" },
    },
  },
  "sv-en": {
    fast: {
      version: "1.0",
      model: { path: "main-workspace/translations-models/c9320d7a-0b85-444f-8b8e-4b83ddf86cbb.bin", size: 17141051, sha256: "92d79e2725718b84aed486473bdfcbe6bba3e7094922d4bead8a121cfa346372" },
      vocab: { path: "main-workspace/translations-models/60d6442e-ef60-4074-b1b3-330b916d619b.spm", size: 793049, sha256: "93427195fac4125722ed778707478ef78cb77b3fdf1ed5b93bee9fd36e30a8ec" },
      lex: { path: "main-workspace/translations-models/346b91bf-2540-43fa-a7d2-684e02f19252.bin", size: 4645680, sha256: "1c4640765e806d905cdc4f51158f6f869c78709b9e8a43070877965fa13c160e" },
    },
  },
  "en-fi": {
    fast: {
      version: "1.0",
      model: { path: "main-workspace/translations-models/12b68b63-806f-489a-bacc-7028645b31a9.bin", size: 17141051, sha256: "3d8250c4c2e57efcf9a8e42fafdbd83ea98cea36fe8e4dafcf99f4d4bfc1dacf" },
      vocab: { path: "main-workspace/translations-models/651e17cb-89dd-4b86-abf5-e3dd12925c2c.spm", size: 796433, sha256: "57d9f92c28b75f9595df5ce3df68e0216be16522c7a883b9e5ea42c0166f9221" },
      lex: { path: "main-workspace/translations-models/27b1577f-065e-443d-9e15-f4889495a993.bin", size: 3384772, sha256: "4c2b197d3225140a6496f400013d83af98c87f0f984185c907e0ac468e37b3a5" },
    },
    quality: {
      version: "2.0",
      model: { path: "main-workspace/translations-models/b23aac5b-1f93-407d-be1a-aff19bcd86b4.bin", size: 31561787, sha256: "88b0caa4cc6980d632801cb2b1950748f1dc43ad2ac83678917ad86c720b5cdd" },
      vocab: { path: "main-workspace/translations-models/f98de766-1b61-4245-83f3-0d300232ebe4.spm", size: 818770, sha256: "6a866911427f2916609ae89c7f2f04a78de3fdd8aa183039ecba986635d4f246" },
      lex: { path: "main-workspace/translations-models/a32029c0-5216-49a3-ba89-8f48c29e7188.bin", size: 3490092, sha256: "26e95a87f87e4b0fa9a35524cf9fea691204504453877ba4ac81ccc66af1488c" },
    },
  },
  "fi-en": {
    fast: {
      version: "1.0",
      model: { path: "main-workspace/translations-models/e5f53859-6906-4300-b811-bc9772b84730.bin", size: 17140995, sha256: "1bcc9d3b178ca8d6a99e4ed4263044308cc94381c27b46930252d92fd9445c67" },
      vocab: { path: "main-workspace/translations-models/6e34d9a9-0f0a-4448-a9c1-c73cda71528d.spm", size: 821437, sha256: "30feb41f8297548bd94addd2e3dda57ad1153deaf88870f13764029d673518e0" },
      lex: { path: "main-workspace/translations-models/25a42fc1-8141-4331-8684-f4fb4d000b31.bin", size: 5046280, sha256: "07110471bcdf71ce248a471adc00b6fbb4ead00591a2fbfd24c0d00bcb552595" },
    },
    quality: {
      version: "2.0",
      model: { path: "main-workspace/translations-models/53159619-d082-4a0a-95c3-48b5765bee9b.bin", size: 31561787, sha256: "e3887341f18bcc7787d9b59eb1229b56eefce18d49b7ebf1e62c55d65a377321" },
      vocab: { path: "main-workspace/translations-models/473d4127-c4ad-4e55-8263-15be0bb60985.spm", size: 818770, sha256: "6a866911427f2916609ae89c7f2f04a78de3fdd8aa183039ecba986635d4f246" },
      lex: { path: "main-workspace/translations-models/285fa313-3daa-4117-b6fe-4246295fddab.bin", size: 5195132, sha256: "8bad431e07b062ba47f363b76e4656cc743fd608316d8a4830a4315e44ac9abb" },
    },
  },
  "en-da": {
    fast: {
      version: "1.0",
      model: { path: "main-workspace/translations-models/b832f3bb-5961-4c78-93de-509b9c750abe.bin", size: 17141051, sha256: "0157ed1162dd5a7a0fc6a3cc86014ec21cb47a8febf77164df24d8921270bb29" },
      vocab: { path: "main-workspace/translations-models/8dbcff2f-5e41-4163-adc5-5e5caea9b675.spm", size: 795349, sha256: "b06349522bf053e4a6f01efc4d1450e4fe35717a938a82831988c087229c9619" },
      lex: { path: "main-workspace/translations-models/3ef0b3ec-7989-47b3-affb-7098159745a0.bin", size: 3864788, sha256: "d183786cae59a5df06d5b00c58e3ec2a5791d302240a65540fc6a1da2b66eada" },
    },
  },
  "da-en": {
    fast: {
      version: "1.0",
      model: { path: "main-workspace/translations-models/80b27539-da6a-4e69-90b5-138975866a2d.bin", size: 17141051, sha256: "2c1ace24220c905404bbb1de14bfeda8a391ef8d6c56f3b193a9d3e340d99b12" },
      vocab: { path: "main-workspace/translations-models/492756d4-6932-4465-9ebf-dd402fb2e487.spm", size: 796018, sha256: "b9392fcd9c53b802628d33a160f6eb52ca3d25a07ec9e015ab93b6bd5c7e8033" },
      lex: { path: "main-workspace/translations-models/f5eb2acc-9170-4ad6-9251-019dc107692a.bin", size: 4489412, sha256: "e5f50fba646e0d3cedf2957575aa84c3bdca6798ce32ccd63c956fc043d774a3" },
    },
  },
  "en-sk": {
    fast: {
      version: "1.0a1",
      model: { path: "main-workspace/translations-models/14d1bc01-c5fc-4479-a8a6-1c36199059d5.bin", size: 17141051, sha256: "6806173ad92e25de54bd3eed91248cddeff622dd9e8133dc956d39204c296395" },
      vocab: { path: "main-workspace/translations-models/16664cd5-a375-4570-abfe-a7e18e1a343a.spm", size: 808888, sha256: "cfa6a9e601d74686b117f041eb1ad9de94c34219110b67367d570a9e27026a46" },
      lex: { path: "main-workspace/translations-models/4f01b825-b35a-4ec3-ac44-f7c4a6e2978a.bin", size: 3284256, sha256: "5cae8b042d1a7eb19cfcebd3bb45fafd2faf2a963a7693775079afdbf0393c9c" },
    },
    quality: {
      version: "2.1",
      model: { path: "main-workspace/translations-models/12877c48-8898-4f14-bae8-ef4cf35a54c8.bin", size: 31561787, sha256: "e33af359fd58c8958104b1b74b3ea302800ccba2f125c1629e09d7f9dd9a3804" },
      vocab: { path: "main-workspace/translations-models/eabd7f47-1ca3-45a4-b04d-45b9a3e05ec0.spm", size: 808888, sha256: "cfa6a9e601d74686b117f041eb1ad9de94c34219110b67367d570a9e27026a46" },
      lex: { path: "main-workspace/translations-models/f6894c37-5ceb-4f57-82f3-9fa8ece22eaa.bin", size: 3356348, sha256: "f3d1aec4ee5246d6a6ee5dc7ed4c6b18f6071c7baca69bf1344aef675b95515d" },
    },
  },
  "sk-en": {
    fast: {
      version: "1.0",
      model: { path: "main-workspace/translations-models/280f0757-15d3-48a4-a67f-4af2d3f6c963.bin", size: 17141051, sha256: "1686f94838ace314719e945606a09a66dafd40847dd3fd352ad3f7a969aac62f" },
      vocab: { path: "main-workspace/translations-models/9082a61c-aaf0-4c44-a8df-1388c5d2de5d.spm", size: 808082, sha256: "7d25655bd15f34d77db5d2cb96a51c7943c5528f37f83b677a09bb0ea4e4f59b" },
      lex: { path: "main-workspace/translations-models/0bd69a2c-39d7-488a-b9e0-38a37a6f9d75.bin", size: 4913324, sha256: "18577a7ded6b9957c948f2a384683f7ce09def42336c8141eee7ba86b79e2c8e" },
    },
  },
  "en-sl": {
    fast: {
      version: "1.0",
      model: { path: "main-workspace/translations-models/55a96ed6-dffa-4d8d-90d8-f77f41d76db6.bin", size: 17141051, sha256: "d17b4e7ad9cdf53341b69b388f68919133bb40e009691c2648f635d15622a217" },
      vocab: { path: "main-workspace/translations-models/cab6f9bc-d874-41ad-be8b-259caf27e975.spm", size: 803212, sha256: "7cd295383c46824c05a05db76b543d3595f2516537dd22b77190a45c8919224d" },
      lex: { path: "main-workspace/translations-models/ce3ebb30-7688-44b0-a699-0a7089719e80.bin", size: 3318048, sha256: "11b7b9fa6ac9e43f2d34faef239889334b4b57925ffd319fe7f709055338cf06" },
    },
    quality: {
      version: "2.1",
      model: { path: "main-workspace/translations-models/610871e1-4cd4-4100-a755-a95b2d0a9d77.bin", size: 31561787, sha256: "a34fc5cc2f52733f64e37f8512cf1ddc4723c08a7a1a59d01fc2b6e641fc2280" },
      vocab: { path: "main-workspace/translations-models/9e2de2b5-cfd8-4a7a-bb2b-59300824e168.spm", size: 803212, sha256: "7cd295383c46824c05a05db76b543d3595f2516537dd22b77190a45c8919224d" },
      lex: { path: "main-workspace/translations-models/2f02539c-c552-41ba-8ccc-a2c10372226f.bin", size: 3428300, sha256: "2190798297bc12505f917189defcf451ab5bd2e815bc05df244dc291dc2ae63b" },
    },
  },
  "sl-en": {
    fast: {
      version: "1.1",
      model: { path: "main-workspace/translations-models/ff130150-9068-4182-bc33-375d99a5b324.bin", size: 17141051, sha256: "70b17f5367dbb25903cba54da5250f34fc9dcb5b137f7f24d57a943bcc55c3a2" },
      vocab: { path: "main-workspace/translations-models/aadd6a6e-17d7-434e-ad4f-10ce8525bbf1.spm", size: 803078, sha256: "54ed331d3435e2bdc5b02462180197b77631f466fc0e61897b5469449857dd2b" },
      lex: { path: "main-workspace/translations-models/7e1d2b64-5cbe-42ad-8bd4-5938899e48f4.bin", size: 4588660, sha256: "7df48c47f08c851a72756628860104cc04e9c0e415a15d74cd6974605beb866a" },
    },
    quality: {
      version: "2.1",
      model: { path: "main-workspace/translations-models/19d1f495-2dda-4dc1-829a-b463f38624ba.bin", size: 31561787, sha256: "9d15df58b60048366de4f7b6e727157ffdaea3a0fd1c1759ce232b057e2f991c" },
      vocab: { path: "main-workspace/translations-models/696fd002-1716-48cc-adb8-b9dc5f08c2a7.spm", size: 803078, sha256: "54ed331d3435e2bdc5b02462180197b77631f466fc0e61897b5469449857dd2b" },
      lex: { path: "main-workspace/translations-models/fdcff854-c547-423d-bc5a-147e1da06ad0.bin", size: 4320484, sha256: "f456a49e437ccb4a547e4b51480e29c8b83f11e26a3713af35b078cd4dd255cc" },
    },
  },
  "en-hr": {
    fast: {
      version: "1.0",
      model: { path: "main-workspace/translations-models/08947d77-90d5-40ef-a896-560e7cf3c0c7.bin", size: 17141051, sha256: "29ba32235778da3e38cfeb0d7f36eaf8dc37c961ff8651d86f7cae7e29e97d88" },
      vocab: { path: "main-workspace/translations-models/15b77cc4-84ff-47c2-b54c-6075910ef1ce.spm", size: 796935, sha256: "7b75fe5ee12743c787a393489d8810adc3ca6cefe0142e8993227dd125d224b3" },
      lex: { path: "main-workspace/translations-models/9d7acc73-dba2-4d5e-9e6b-3b58a6ef6a27.bin", size: 3319896, sha256: "b811d67aca11e12e6bd956c1b4a1e74c6162d71e9ac259bfff415fbb90c3f666" },
    },
  },
  "hr-en": {
    fast: {
      version: "1.0",
      model: { path: "main-workspace/translations-models/5fac58c4-3e2f-4bd5-83ed-a79854690eb3.bin", size: 17141051, sha256: "fa6c8220d3f1c41eb75b720859971dbe3acb6bf63691656c58faa4cdc28d918d" },
      vocab: { path: "main-workspace/translations-models/28050743-d5bd-4407-99f5-8bee12db36fc.spm", size: 796159, sha256: "4e9cc10e8ff4a4ed64fc90b45835385690e55f49b40e8efe471597d2e3a9cd24" },
      lex: { path: "main-workspace/translations-models/ac72b3bf-3886-4951-bc25-50814d071313.bin", size: 3860080, sha256: "c9ef83603e41f78d41fa601ba9c7196be58518bd964bfe364f325665bc8bc7d0" },
    },
  },
}

/** Resolve the 1 or 2 model pairs needed to translate from -> to. */
export function routeFor(from, to) {
  if (!from || !to || from === to) return []
  const direct = from + '-' + to
  if (MODELS[direct]) return [direct]
  const first = from + '-en'
  const second = 'en-' + to
  if (MODELS[first] && MODELS[second]) return [first, second]
  return []
}

/** Pick the best available tier (fast or quality) for a pair. */
export function specOf(pair, tier = 'fast') {
  const entry = MODELS[pair]
  if (!entry) return null
  const picked = entry[tier] ? tier : entry.fast ? 'fast' : 'quality'
  const spec = entry[picked]
  return { pair, tier: picked, ...spec, totalSize: spec.model.size + spec.vocab.size + spec.lex.size }
}

/** Cache key for one part (model, vocab, lex) of a pair and tier. */
export const cacheKeyOf = (pair, tier, part) => pair + '.' + tier + '.' + part

/** Normalized two-letter language code matching our catalog, or null. */
export function normalizeLang(code) {
  const clean = String(code ?? '').toLowerCase().trim().split(/[-_]/)[0]
  if (clean === 'ge' || clean === 'ger' || clean === 'deu') return 'de'
  if (clean === 'eng') return 'en'
  if (clean === 'rus') return 'ru'
  if (clean === 'fra' || clean === 'fre') return 'fr'
  if (clean === 'ron' || clean === 'rum') return 'ro'
  return LANGUAGE_CODES.has(clean) ? clean : null
}
