//! Catalog of downloadable offline voice packs (Kokoro-RU, Supertonic, Kokoro multilingual, Piper).

use serde::Serialize;

/// Where sherpa-onnx publishes its voice packs.
pub(super) const BASE: &str = "https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models";
/// HuggingFace repository for Russian Kokoro-82M (OpenRAIL-M).
pub(super) const KOKORO_RU_BASE: &str = "https://huggingface.co/zaakirio/kokoro-ru/resolve/main";
/// Shared directory for the Russian stress dictionary and acute-aware espeak-ng ru_dict.
pub(super) const RU_G2P_DIR: &str = ".ru-g2p";
/// Written last into a pack's folder: without it the folder is an unfinished download.
pub(super) const READY: &str = ".ready";

#[derive(Clone, Copy, PartialEq, Serialize)]
#[serde(rename_all = "lowercase")]
pub(super) enum Engine {
    Supertonic,
    Kokoro,
    Piper,
}

#[derive(Clone, Copy)]
pub(super) enum Source {
    /// A `.tar.bz2` release archive from k2-fsa/sherpa-onnx.
    SherpaArchive,
    /// Russian Kokoro-82M from zaakirio/kokoro-ru + RUAccent stress dictionary.
    KokoroRu {
        model_file: &'static str,
        out_name: &'static str,
        voices: &'static [(&'static str, &'static str)],
    },
}

pub(super) struct Pack {
    /// The archive's name (without .tar.bz2), and the folder it unpacks to.
    pub id: &'static str,
    pub engine: Engine,
    pub source: Source,
    /// The download, in MB.
    pub size: u32,
    pub voices: &'static [V],
    /// Every voice speaks all of these (Supertonic): in the book's language, when it is one of them.
    pub langs: &'static [&'static str],
}

pub(super) struct V {
    /// The speaker in the model.
    pub sid: i32,
    pub name: &'static str,
    /// BCP 47, as the page's voices have it.
    pub lang: &'static str,
    /// The espeak-ng voice that turns this language's words into sounds.
    pub espeak: &'static str,
}

const fn v(sid: i32, name: &'static str, lang: &'static str, espeak: &'static str) -> V {
    V { sid, name, lang, espeak }
}

macro_rules! piper {
    ($id:literal, $size:literal, $name:literal, $lang:literal, $espeak:literal) => {
        Pack {
            id: $id,
            engine: Engine::Piper,
            source: Source::SherpaArchive,
            size: $size,
            voices: &[v(0, $name, $lang, $espeak)],
            langs: &[],
        }
    };
}

/// Kokoro's voices worth offering (of its 54): English, French, Spanish, Italian, Portuguese and Hindi.
const KOKORO: &[V] = &[
    v(3, "Heart", "en-US", "en-us"),
    v(2, "Bella", "en-US", "en-us"),
    v(6, "Nicole", "en-US", "en-us"),
    v(16, "Michael", "en-US", "en-us"),
    v(14, "Fenrir", "en-US", "en-us"),
    v(18, "Puck", "en-US", "en-us"),
    v(21, "Emma", "en-GB", "en-gb"),
    v(22, "Isabella", "en-GB", "en-gb"),
    v(26, "George", "en-GB", "en-gb"),
    v(25, "Fable", "en-GB", "en-gb"),
    v(30, "Siwis", "fr-FR", "fr-fr"),
    v(28, "Dora", "es-ES", "es"),
    v(29, "Alex", "es-ES", "es"),
    v(35, "Sara", "it-IT", "it"),
    v(36, "Nicola", "it-IT", "it"),
    v(42, "Dora", "pt-BR", "pt-br"),
    v(43, "Alex", "pt-BR", "pt-br"),
    v(31, "Alpha", "hi-IN", "hi"),
    v(33, "Omega", "hi-IN", "hi"),
];

const KOKORO_RU_FEMALE: &[V] = &[v(0, "Sveta", "ru-RU", "ru"), v(1, "Masha", "ru-RU", "ru")];
const KOKORO_RU_MALE: &[V] = &[v(0, "Dima", "ru-RU", "ru")];

/// Supertonic's ten voices, each speaking all its languages ("mul": the language comes with the text).
const SUPERTONIC: &[V] = &[
    v(0, "F1", "mul", ""),
    v(1, "F2", "mul", ""),
    v(2, "F3", "mul", ""),
    v(3, "F4", "mul", ""),
    v(4, "F5", "mul", ""),
    v(5, "M1", "mul", ""),
    v(6, "M2", "mul", ""),
    v(7, "M3", "mul", ""),
    v(8, "M4", "mul", ""),
    v(9, "M5", "mul", ""),
];

pub(super) const PACKS: &[Pack] = &[
    Pack {
        id: "kokoro-ru-v2-fp32",
        engine: Engine::Kokoro,
        source: Source::KokoroRu {
            model_file: "onnx/model.onnx",
            out_name: "model.onnx",
            voices: &[("sveta", "voices/sveta.bin"), ("masha", "voices/masha.bin")],
        },
        size: 312,
        voices: KOKORO_RU_FEMALE,
        langs: &[],
    },
    Pack {
        id: "kokoro-ru-v2",
        engine: Engine::Kokoro,
        source: Source::KokoroRu {
            model_file: "onnx/model_quantized.onnx",
            out_name: "model.int8.onnx",
            voices: &[("sveta", "voices/sveta.bin"), ("masha", "voices/masha.bin")],
        },
        size: 154,
        voices: KOKORO_RU_FEMALE,
        langs: &[],
    },
    Pack {
        id: "kokoro-ru-v2-dima-fp32",
        engine: Engine::Kokoro,
        source: Source::KokoroRu {
            model_file: "onnx/model_dima.onnx",
            out_name: "model.onnx",
            voices: &[("dima", "voices/dima.bin")],
        },
        size: 311,
        voices: KOKORO_RU_MALE,
        langs: &[],
    },
    Pack {
        id: "kokoro-ru-v2-dima",
        engine: Engine::Kokoro,
        source: Source::KokoroRu {
            model_file: "onnx/model_dima_quantized.onnx",
            out_name: "model.int8.onnx",
            voices: &[("dima", "voices/dima.bin")],
        },
        size: 133,
        voices: KOKORO_RU_MALE,
        langs: &[],
    },
    Pack {
        id: "sherpa-onnx-supertonic-3-tts-int8-2026-05-11",
        engine: Engine::Supertonic,
        source: Source::SherpaArchive,
        size: 122,
        voices: SUPERTONIC,
        langs: &[
            "ar", "bg", "cs", "da", "de", "el", "en", "es", "et", "fi", "fr", "hi", "hr", "hu", "id", "it", "ja", "ko",
            "lt", "lv", "nl", "pl", "pt", "ro", "ru", "sk", "sl", "sv", "tr", "uk", "vi",
        ],
    },
    Pack {
        id: "kokoro-int8-multi-lang-v1_0",
        engine: Engine::Kokoro,
        source: Source::SherpaArchive,
        size: 126,
        voices: KOKORO,
        langs: &[],
    },
    // The same at full size: twice as fast on processors without int8 instructions (older than about 2019).
    Pack {
        id: "kokoro-multi-lang-v1_0",
        engine: Engine::Kokoro,
        source: Source::SherpaArchive,
        size: 333,
        voices: KOKORO,
        langs: &[],
    },
    piper!("vits-piper-en_US-lessac-medium-int8", 19, "Lessac", "en-US", "en-us"),
    piper!("vits-piper-en_US-ryan-medium-int8", 20, "Ryan", "en-US", "en-us"),
    piper!("vits-piper-en_GB-alba-medium-int8", 20, "Alba", "en-GB", "en-gb"),
    piper!("vits-piper-ru_RU-irina-medium-int8", 20, "Irina", "ru-RU", "ru"),
    piper!("vits-piper-ru_RU-denis-medium-int8", 20, "Denis", "ru-RU", "ru"),
    piper!("vits-piper-ru_RU-dmitri-medium-int8", 20, "Dmitri", "ru-RU", "ru"),
    piper!("vits-piper-ru_RU-ruslan-medium-int8", 20, "Ruslan", "ru-RU", "ru"),
    piper!("vits-piper-ro_RO-mihai-medium-int8", 20, "Mihai", "ro-RO", "ro"),
    piper!("vits-piper-fr_FR-siwis-medium-int8", 19, "Siwis", "fr-FR", "fr-fr"),
    piper!("vits-piper-fr_FR-tom-medium-int8", 20, "Tom", "fr-FR", "fr-fr"),
    piper!("vits-piper-de_DE-thorsten-medium-int8", 19, "Thorsten", "de-DE", "de"),
    piper!("vits-piper-es_ES-davefx-medium-int8", 20, "Davefx", "es-ES", "es"),
    piper!("vits-piper-it_IT-paola-medium-int8", 20, "Paola", "it-IT", "it"),
    piper!("vits-piper-pl_PL-gosia-medium-int8", 20, "Gosia", "pl-PL", "pl"),
    piper!("vits-piper-pt_BR-faber-medium-int8", 20, "Faber", "pt-BR", "pt-br"),
];

pub(super) fn pack(id: &str) -> Result<&'static Pack, String> {
    PACKS.iter().find(|p| p.id == id).ok_or_else(|| format!("No voice pack {id}"))
}
