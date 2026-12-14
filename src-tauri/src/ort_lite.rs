//! Lightweight, zero-overhead Rust wrapper around the ONNX Runtime C API (`OrtGetApiBase`)
//! already statically linked into the binary via `sherpa-onnx`.
//!
//! Why direct FFI instead of an extra crate:
//!   1. Zero extra binary size or symbol collisions with sherpa-onnx's static `onnxruntime.lib`.
//!   2. Explicit control over `session.intra_op.allow_spinning = "0"` and `session.inter_op.allow_spinning = "0"`,
//!      preventing worker threads from burning 100% CPU in `_mm_pause()` spin-loops on laptops.
//!   3. Runs both ultra-fast Kitten TTS 2 Nano (returning `waveform` + `durations`) and RUAccent's
//!      tiny neural homograph / ё / OOV-stress models in ~1 ms.

use std::ffi::{c_char, c_int, c_void, CStr, CString};
use std::path::Path;
use std::ptr;
use std::sync::OnceLock;

const ORT_API_VERSION: u32 = 14;
const ORT_LOGGING_LEVEL_ERROR: c_int = 3;
const ORT_ENABLE_ALL: c_int = 99;
const ORT_ARENA_ALLOCATOR: c_int = 0;
const ORT_MEM_TYPE_DEFAULT: c_int = 0;

const ONNX_TENSOR_ELEMENT_DATA_TYPE_FLOAT: c_int = 1;
const ONNX_TENSOR_ELEMENT_DATA_TYPE_INT64: c_int = 7;

#[repr(C)]
struct OrtApiBase {
    get_api: unsafe extern "system" fn(version: u32) -> *const *const c_void,
    get_version_string: unsafe extern "system" fn() -> *const c_char,
}

extern "system" {
    fn OrtGetApiBase() -> *const OrtApiBase;
}

// Verified vtable slot indices from Microsoft's official `onnxruntime_c_api.h` (stable since ORT 1.1).
const IDX_GET_ERROR_MESSAGE: usize = 2;
const IDX_CREATE_ENV: usize = 3;
const IDX_CREATE_SESSION: usize = 7;
const IDX_RUN: usize = 9;
const IDX_CREATE_SESSION_OPTIONS: usize = 10;
const IDX_SET_GRAPH_OPT_LEVEL: usize = 23;
const IDX_SET_INTRA_THREADS: usize = 24;
const IDX_SET_INTER_THREADS: usize = 25;
const IDX_SESSION_GET_INPUT_COUNT: usize = 30;
const IDX_SESSION_GET_OUTPUT_COUNT: usize = 31;
const IDX_SESSION_GET_INPUT_NAME: usize = 36;
const IDX_SESSION_GET_OUTPUT_NAME: usize = 37;
const IDX_CREATE_TENSOR_WITH_DATA: usize = 49;
const IDX_GET_TENSOR_MUTABLE_DATA: usize = 51;
const IDX_GET_DIMS_COUNT: usize = 61;
const IDX_GET_DIMS: usize = 62;
const IDX_GET_ELEMENT_COUNT: usize = 64;
const IDX_GET_TENSOR_TYPE_AND_SHAPE: usize = 65;
const IDX_CREATE_CPU_MEMORY_INFO: usize = 69;
const IDX_ALLOCATOR_FREE: usize = 76;
const IDX_GET_DEFAULT_ALLOCATOR: usize = 78;
const IDX_RELEASE_STATUS: usize = 93;
const IDX_RELEASE_MEMORY_INFO: usize = 94;
const IDX_RELEASE_SESSION: usize = 95;
const IDX_RELEASE_VALUE: usize = 96;
const IDX_RELEASE_TENSOR_INFO: usize = 99;
const IDX_RELEASE_SESSION_OPTIONS: usize = 100;
const IDX_ADD_SESSION_CONFIG_ENTRY: usize = 130;

type OrtStatusPtr = *mut c_void;
type OrtEnvPtr = *mut c_void;
type OrtSessionPtr = *mut c_void;
type OrtSessionOptionsPtr = *mut c_void;
type OrtMemoryInfoPtr = *mut c_void;
type OrtValuePtr = *mut c_void;
type OrtAllocatorPtr = *mut c_void;
type OrtTensorInfoPtr = *mut c_void;

#[derive(Clone, Copy)]
struct Api {
    table: *const *const c_void,
}

unsafe impl Send for Api {}
unsafe impl Sync for Api {}

impl Api {
    fn get() -> Result<Self, String> {
        static API: OnceLock<Result<Api, String>> = OnceLock::new();
        API.get_or_init(|| unsafe {
            let base = OrtGetApiBase();
            if base.is_null() {
                return Err("OrtGetApiBase returned null".into());
            }
            let table = ((*base).get_api)(ORT_API_VERSION);
            if table.is_null() {
                return Err("ONNX Runtime GetApi failed".into());
            }
            Ok(Api { table })
        })
        .clone()
    }

    #[inline]
    unsafe fn slot(&self, idx: usize) -> *const c_void {
        *self.table.add(idx)
    }

    unsafe fn check(&self, status: OrtStatusPtr) -> Result<(), String> {
        if status.is_null() {
            return Ok(());
        }
        let get_msg: unsafe extern "system" fn(OrtStatusPtr) -> *const c_char =
            std::mem::transmute(self.slot(IDX_GET_ERROR_MESSAGE));
        let release: unsafe extern "system" fn(OrtStatusPtr) =
            std::mem::transmute(self.slot(IDX_RELEASE_STATUS));
        let c_msg = get_msg(status);
        let msg = if c_msg.is_null() {
            "ONNX Runtime error".to_string()
        } else {
            CStr::from_ptr(c_msg).to_string_lossy().into_owned()
        };
        release(status);
        Err(msg)
    }
}

struct GlobalEnv {
    env: OrtEnvPtr,
    mem_info: OrtMemoryInfoPtr,
}

unsafe impl Send for GlobalEnv {}
unsafe impl Sync for GlobalEnv {}

fn global_env(api: Api) -> Result<&'static GlobalEnv, String> {
    static ENV: OnceLock<Result<GlobalEnv, String>> = OnceLock::new();
    ENV.get_or_init(|| unsafe {
        let create_env: unsafe extern "system" fn(c_int, *const c_char, *mut OrtEnvPtr) -> OrtStatusPtr =
            std::mem::transmute(api.slot(IDX_CREATE_ENV));
        let log_id = CString::new("readahead").unwrap();
        let mut env: OrtEnvPtr = ptr::null_mut();
        api.check(create_env(ORT_LOGGING_LEVEL_ERROR, log_id.as_ptr(), &mut env))?;

        let create_mem: unsafe extern "system" fn(c_int, c_int, *mut OrtMemoryInfoPtr) -> OrtStatusPtr =
            std::mem::transmute(api.slot(IDX_CREATE_CPU_MEMORY_INFO));
        let mut mem_info: OrtMemoryInfoPtr = ptr::null_mut();
        api.check(create_mem(ORT_ARENA_ALLOCATOR, ORT_MEM_TYPE_DEFAULT, &mut mem_info))?;

        Ok(GlobalEnv { env, mem_info })
    })
    .as_ref()
    .map_err(Clone::clone)
}

pub enum TensorInput<'a> {
    I64 { data: &'a [i64], shape: &'a [i64] },
    F32 { data: &'a [f32], shape: &'a [i64] },
}

pub struct TensorOutput<T> {
    pub data: Vec<T>,
    pub shape: Vec<i64>,
}

pub struct OrtSession {
    api: Api,
    session: OrtSessionPtr,
    input_names: Vec<String>,
    output_names: Vec<String>,
}

unsafe impl Send for OrtSession {}
unsafe impl Sync for OrtSession {}

impl Drop for OrtSession {
    fn drop(&mut self) {
        if !self.session.is_null() {
            unsafe {
                let release: unsafe extern "system" fn(OrtSessionPtr) =
                    std::mem::transmute(self.api.slot(IDX_RELEASE_SESSION));
                release(self.session);
            }
        }
    }
}

impl OrtSession {
    /// Load an ONNX model with `ORT_ENABLE_ALL` graph optimizations and **zero thread spin-waiting**
    /// (`allow_spinning = 0`) so laptop CPUs stay cool between inference calls.
    pub fn load(path: &Path, intra_threads: i32) -> Result<Self, String> {
        let api = Api::get()?;
        let g = global_env(api)?;

        unsafe {
            let create_opts: unsafe extern "system" fn(*mut OrtSessionOptionsPtr) -> OrtStatusPtr =
                std::mem::transmute(api.slot(IDX_CREATE_SESSION_OPTIONS));
            let release_opts: unsafe extern "system" fn(OrtSessionOptionsPtr) =
                std::mem::transmute(api.slot(IDX_RELEASE_SESSION_OPTIONS));
            let set_opt_level: unsafe extern "system" fn(OrtSessionOptionsPtr, c_int) -> OrtStatusPtr =
                std::mem::transmute(api.slot(IDX_SET_GRAPH_OPT_LEVEL));
            let set_intra: unsafe extern "system" fn(OrtSessionOptionsPtr, c_int) -> OrtStatusPtr =
                std::mem::transmute(api.slot(IDX_SET_INTRA_THREADS));
            let set_inter: unsafe extern "system" fn(OrtSessionOptionsPtr, c_int) -> OrtStatusPtr =
                std::mem::transmute(api.slot(IDX_SET_INTER_THREADS));
            let add_cfg: unsafe extern "system" fn(OrtSessionOptionsPtr, *const c_char, *const c_char) -> OrtStatusPtr =
                std::mem::transmute(api.slot(IDX_ADD_SESSION_CONFIG_ENTRY));

            let mut opts: OrtSessionOptionsPtr = ptr::null_mut();
            api.check(create_opts(&mut opts))?;

            let res = (|| -> Result<OrtSessionPtr, String> {
                api.check(set_opt_level(opts, ORT_ENABLE_ALL))?;
                api.check(set_intra(opts, intra_threads.max(1)))?;
                api.check(set_inter(opts, 1))?;

                // Critical thermal optimization: disable busy-wait spinning on worker threads.
                let zero = CString::new("0").unwrap();
                for key in ["session.intra_op.allow_spinning", "session.inter_op.allow_spinning"] {
                    let k = CString::new(key).unwrap();
                    let _ = api.check(add_cfg(opts, k.as_ptr(), zero.as_ptr()));
                }

                let mut session: OrtSessionPtr = ptr::null_mut();
                #[cfg(windows)]
                {
                    use std::os::windows::ffi::OsStrExt;
                    let wide: Vec<u16> = path.as_os_str().encode_wide().chain(std::iter::once(0)).collect();
                    let create_sess: unsafe extern "system" fn(
                        OrtEnvPtr,
                        *const u16,
                        OrtSessionOptionsPtr,
                        *mut OrtSessionPtr,
                    ) -> OrtStatusPtr = std::mem::transmute(api.slot(IDX_CREATE_SESSION));
                    api.check(create_sess(g.env, wide.as_ptr(), opts, &mut session))?;
                }
                #[cfg(not(windows))]
                {
                    let c_path = CString::new(path.to_string_lossy().as_bytes()).map_err(|e| e.to_string())?;
                    let create_sess: unsafe extern "system" fn(
                        OrtEnvPtr,
                        *const c_char,
                        OrtSessionOptionsPtr,
                        *mut OrtSessionPtr,
                    ) -> OrtStatusPtr = std::mem::transmute(api.slot(IDX_CREATE_SESSION));
                    api.check(create_sess(g.env, c_path.as_ptr(), opts, &mut session))?;
                }
                Ok(session)
            })();

            release_opts(opts);
            let session = res?;

            let get_alloc: unsafe extern "system" fn(*mut OrtAllocatorPtr) -> OrtStatusPtr =
                std::mem::transmute(api.slot(IDX_GET_DEFAULT_ALLOCATOR));
            let alloc_free: unsafe extern "system" fn(OrtAllocatorPtr, *mut c_void) -> OrtStatusPtr =
                std::mem::transmute(api.slot(IDX_ALLOCATOR_FREE));
            let get_in_count: unsafe extern "system" fn(OrtSessionPtr, *mut usize) -> OrtStatusPtr =
                std::mem::transmute(api.slot(IDX_SESSION_GET_INPUT_COUNT));
            let get_out_count: unsafe extern "system" fn(OrtSessionPtr, *mut usize) -> OrtStatusPtr =
                std::mem::transmute(api.slot(IDX_SESSION_GET_OUTPUT_COUNT));
            let get_in_name: unsafe extern "system" fn(
                OrtSessionPtr,
                usize,
                OrtAllocatorPtr,
                *mut *mut c_char,
            ) -> OrtStatusPtr = std::mem::transmute(api.slot(IDX_SESSION_GET_INPUT_NAME));
            let get_out_name: unsafe extern "system" fn(
                OrtSessionPtr,
                usize,
                OrtAllocatorPtr,
                *mut *mut c_char,
            ) -> OrtStatusPtr = std::mem::transmute(api.slot(IDX_SESSION_GET_OUTPUT_NAME));

            let mut alloc: OrtAllocatorPtr = ptr::null_mut();
            api.check(get_alloc(&mut alloc))?;

            let mut in_count = 0usize;
            api.check(get_in_count(session, &mut in_count))?;
            let mut input_names = Vec::with_capacity(in_count);
            for i in 0..in_count {
                let mut name_ptr: *mut c_char = ptr::null_mut();
                api.check(get_in_name(session, i, alloc, &mut name_ptr))?;
                let s = CStr::from_ptr(name_ptr).to_string_lossy().into_owned();
                let _ = api.check(alloc_free(alloc, name_ptr as *mut c_void));
                input_names.push(s);
            }

            let mut out_count = 0usize;
            api.check(get_out_count(session, &mut out_count))?;
            let mut output_names = Vec::with_capacity(out_count);
            for i in 0..out_count {
                let mut name_ptr: *mut c_char = ptr::null_mut();
                api.check(get_out_name(session, i, alloc, &mut name_ptr))?;
                let s = CStr::from_ptr(name_ptr).to_string_lossy().into_owned();
                let _ = api.check(alloc_free(alloc, name_ptr as *mut c_void));
                output_names.push(s);
            }

            Ok(Self { api, session, input_names, output_names })
        }
    }

    pub fn has_input(&self, name: &str) -> bool {
        self.input_names.iter().any(|n| n == name)
    }

    pub fn output_names(&self) -> &[String] {
        &self.output_names
    }

    /// Run inference and return raw `OrtValue` handles for the requested output names.
    unsafe fn run_raw(
        &self,
        inputs: &[(&str, TensorInput<'_>)],
        wanted_outputs: &[&str],
    ) -> Result<Vec<OrtValuePtr>, String> {
        let g = global_env(self.api)?;
        let create_tensor: unsafe extern "system" fn(
            OrtMemoryInfoPtr,
            *mut c_void,
            usize,
            *const i64,
            usize,
            c_int,
            *mut OrtValuePtr,
        ) -> OrtStatusPtr = std::mem::transmute(self.api.slot(IDX_CREATE_TENSOR_WITH_DATA));
        let release_val: unsafe extern "system" fn(OrtValuePtr) =
            std::mem::transmute(self.api.slot(IDX_RELEASE_VALUE));
        let run_fn: unsafe extern "system" fn(
            OrtSessionPtr,
            *const c_void,
            *const *const c_char,
            *const OrtValuePtr,
            usize,
            *const *const c_char,
            usize,
            *mut OrtValuePtr,
        ) -> OrtStatusPtr = std::mem::transmute(self.api.slot(IDX_RUN));

        let mut c_in_names = Vec::with_capacity(inputs.len());
        let mut in_values: Vec<OrtValuePtr> = Vec::with_capacity(inputs.len());

        let build_res = (|| -> Result<(), String> {
            for &(name, ref tensor) in inputs {
                c_in_names.push(CString::new(name).map_err(|e| e.to_string())?);
                let mut val: OrtValuePtr = ptr::null_mut();
                match *tensor {
                    TensorInput::I64 { data, shape } => {
                        self.api.check(create_tensor(
                            g.mem_info,
                            data.as_ptr() as *mut c_void,
                            std::mem::size_of_val(data),
                            shape.as_ptr(),
                            shape.len(),
                            ONNX_TENSOR_ELEMENT_DATA_TYPE_INT64,
                            &mut val,
                        ))?;
                    }
                    TensorInput::F32 { data, shape } => {
                        self.api.check(create_tensor(
                            g.mem_info,
                            data.as_ptr() as *mut c_void,
                            std::mem::size_of_val(data),
                            shape.as_ptr(),
                            shape.len(),
                            ONNX_TENSOR_ELEMENT_DATA_TYPE_FLOAT,
                            &mut val,
                        ))?;
                    }
                }
                in_values.push(val);
            }
            Ok(())
        })();

        if let Err(e) = build_res {
            for v in in_values {
                if !v.is_null() {
                    release_val(v);
                }
            }
            return Err(e);
        }

        let in_name_ptrs: Vec<*const c_char> = c_in_names.iter().map(|s| s.as_ptr()).collect();
        let c_out_names: Vec<CString> = wanted_outputs
            .iter()
            .map(|&s| CString::new(s).unwrap())
            .collect();
        let out_name_ptrs: Vec<*const c_char> = c_out_names.iter().map(|s| s.as_ptr()).collect();
        let mut out_values: Vec<OrtValuePtr> = vec![ptr::null_mut(); wanted_outputs.len()];

        let run_status = run_fn(
            self.session,
            ptr::null(),
            in_name_ptrs.as_ptr(),
            in_values.as_ptr(),
            in_values.len(),
            out_name_ptrs.as_ptr(),
            out_name_ptrs.len(),
            out_values.as_mut_ptr(),
        );

        for v in in_values {
            if !v.is_null() {
                release_val(v);
            }
        }

        if let Err(e) = self.api.check(run_status) {
            for v in out_values {
                if !v.is_null() {
                    release_val(v);
                }
            }
            return Err(e);
        }

        Ok(out_values)
    }

    unsafe fn extract_tensor<T: Copy>(&self, val: OrtValuePtr) -> Result<TensorOutput<T>, String> {
        let get_info: unsafe extern "system" fn(OrtValuePtr, *mut OrtTensorInfoPtr) -> OrtStatusPtr =
            std::mem::transmute(self.api.slot(IDX_GET_TENSOR_TYPE_AND_SHAPE));
        let release_info: unsafe extern "system" fn(OrtTensorInfoPtr) =
            std::mem::transmute(self.api.slot(IDX_RELEASE_TENSOR_INFO));
        let get_dims_count: unsafe extern "system" fn(OrtTensorInfoPtr, *mut usize) -> OrtStatusPtr =
            std::mem::transmute(self.api.slot(IDX_GET_DIMS_COUNT));
        let get_dims: unsafe extern "system" fn(OrtTensorInfoPtr, *mut i64, usize) -> OrtStatusPtr =
            std::mem::transmute(self.api.slot(IDX_GET_DIMS));
        let get_elem_count: unsafe extern "system" fn(OrtTensorInfoPtr, *mut usize) -> OrtStatusPtr =
            std::mem::transmute(self.api.slot(IDX_GET_ELEMENT_COUNT));
        let get_data: unsafe extern "system" fn(OrtValuePtr, *mut *mut c_void) -> OrtStatusPtr =
            std::mem::transmute(self.api.slot(IDX_GET_TENSOR_MUTABLE_DATA));

        let mut info: OrtTensorInfoPtr = ptr::null_mut();
        self.api.check(get_info(val, &mut info))?;

        let res = (|| -> Result<TensorOutput<T>, String> {
            let mut ndim = 0usize;
            self.api.check(get_dims_count(info, &mut ndim))?;
            let mut shape = vec![0i64; ndim];
            if ndim > 0 {
                self.api.check(get_dims(info, shape.as_mut_ptr(), ndim))?;
            }
            let mut elem_count = 0usize;
            self.api.check(get_elem_count(info, &mut elem_count))?;
            let mut raw_ptr: *mut c_void = ptr::null_mut();
            self.api.check(get_data(val, &mut raw_ptr))?;
            let slice = if elem_count == 0 || raw_ptr.is_null() {
                &[]
            } else {
                std::slice::from_raw_parts(raw_ptr as *const T, elem_count)
            };
            Ok(TensorOutput { data: slice.to_vec(), shape })
        })();

        release_info(info);
        res
    }

    /// Run a session expecting a single `f32` output tensor (first output).
    pub fn run_f32(&self, inputs: &[(&str, TensorInput<'_>)]) -> Result<TensorOutput<f32>, String> {
        let out_name = self.output_names.first().ok_or("Model has no outputs")?.as_str();
        unsafe {
            let vals = self.run_raw(inputs, &[out_name])?;
            let release_val: unsafe extern "system" fn(OrtValuePtr) =
                std::mem::transmute(self.api.slot(IDX_RELEASE_VALUE));
            let res = self.extract_tensor::<f32>(vals[0]);
            release_val(vals[0]);
            res
        }
    }

    /// Run a Kitten / StyleTTS2 session returning `(waveform_f32, optional_durations_i64)`.
    pub fn run_waveform_and_durations(
        &self,
        inputs: &[(&str, TensorInput<'_>)],
    ) -> Result<(Vec<f32>, Option<Vec<i64>>), String> {
        if self.output_names.len() >= 2 {
            let o0 = self.output_names[0].as_str();
            let o1 = self.output_names[1].as_str();
            unsafe {
                let vals = self.run_raw(inputs, &[o0, o1])?;
                let release_val: unsafe extern "system" fn(OrtValuePtr) =
                    std::mem::transmute(self.api.slot(IDX_RELEASE_VALUE));
                let wav = self.extract_tensor::<f32>(vals[0]);
                let dur = self.extract_tensor::<i64>(vals[1]).ok().map(|t| t.data);
                release_val(vals[0]);
                release_val(vals[1]);
                Ok((wav?.data, dur))
            }
        } else {
            Ok((self.run_f32(inputs)?.data, None))
        }
    }
}
