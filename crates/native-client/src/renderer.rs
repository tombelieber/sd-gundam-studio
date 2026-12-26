use crate::shaders::{
    compose_building_shader, compose_hk3d_photo_shader, compose_landmark_shader,
    compose_sky_shader, compose_water_shader,
};
use crate::world_pack::{BuildingInstance, LandmarkVertex, LoadedWorldPack, PhotoVertex};
use bytemuck::{Pod, Zeroable};
use glam::{Mat4, Vec3};
use image::{ImageBuffer, Rgba};
use std::path::Path;
use std::sync::Arc;
use std::time::Instant;
use wgpu::util::DeviceExt;
use winit::application::ApplicationHandler;
use winit::event::{ElementState, WindowEvent};
use winit::event_loop::{ActiveEventLoop, EventLoop};
use winit::keyboard::{KeyCode, PhysicalKey};
use winit::window::{Window, WindowAttributes, WindowId};

#[repr(C)]
#[derive(Copy, Clone, Pod, Zeroable)]
struct FrameUniforms {
    view_proj: [[f32; 4]; 4],
    inv_view_proj: [[f32; 4]; 4],
    eye_pos: [f32; 4],
    sun_dir: [f32; 4],
    atmosphere: [f32; 4],
}

#[repr(C)]
#[derive(Copy, Clone, Pod, Zeroable)]
struct CubeVertex {
    pos: [f32; 3],
    norm: [f32; 3],
}

const CUBE_VERTS: [CubeVertex; 36] = [
    // +Z
    CubeVertex { pos: [-0.5, -0.5, 0.5], norm: [0.0, 0.0, 1.0] },
    CubeVertex { pos: [0.5, -0.5, 0.5], norm: [0.0, 0.0, 1.0] },
    CubeVertex { pos: [0.5, 0.5, 0.5], norm: [0.0, 0.0, 1.0] },
    CubeVertex { pos: [-0.5, -0.5, 0.5], norm: [0.0, 0.0, 1.0] },
    CubeVertex { pos: [0.5, 0.5, 0.5], norm: [0.0, 0.0, 1.0] },
    CubeVertex { pos: [-0.5, 0.5, 0.5], norm: [0.0, 0.0, 1.0] },
    // -Z
    CubeVertex { pos: [0.5, -0.5, -0.5], norm: [0.0, 0.0, -1.0] },
    CubeVertex { pos: [-0.5, -0.5, -0.5], norm: [0.0, 0.0, -1.0] },
    CubeVertex { pos: [-0.5, 0.5, -0.5], norm: [0.0, 0.0, -1.0] },
    CubeVertex { pos: [0.5, -0.5, -0.5], norm: [0.0, 0.0, -1.0] },
    CubeVertex { pos: [-0.5, 0.5, -0.5], norm: [0.0, 0.0, -1.0] },
    CubeVertex { pos: [0.5, 0.5, -0.5], norm: [0.0, 0.0, -1.0] },
    // +X
    CubeVertex { pos: [0.5, -0.5, 0.5], norm: [1.0, 0.0, 0.0] },
    CubeVertex { pos: [0.5, -0.5, -0.5], norm: [1.0, 0.0, 0.0] },
    CubeVertex { pos: [0.5, 0.5, -0.5], norm: [1.0, 0.0, 0.0] },
    CubeVertex { pos: [0.5, -0.5, 0.5], norm: [1.0, 0.0, 0.0] },
    CubeVertex { pos: [0.5, 0.5, -0.5], norm: [1.0, 0.0, 0.0] },
    CubeVertex { pos: [0.5, 0.5, 0.5], norm: [1.0, 0.0, 0.0] },
    // -X
    CubeVertex { pos: [-0.5, -0.5, -0.5], norm: [-1.0, 0.0, 0.0] },
    CubeVertex { pos: [-0.5, -0.5, 0.5], norm: [-1.0, 0.0, 0.0] },
    CubeVertex { pos: [-0.5, 0.5, 0.5], norm: [-1.0, 0.0, 0.0] },
    CubeVertex { pos: [-0.5, -0.5, -0.5], norm: [-1.0, 0.0, 0.0] },
    CubeVertex { pos: [-0.5, 0.5, 0.5], norm: [-1.0, 0.0, 0.0] },
    CubeVertex { pos: [-0.5, 0.5, -0.5], norm: [-1.0, 0.0, 0.0] },
    // +Y
    CubeVertex { pos: [-0.5, 0.5, 0.5], norm: [0.0, 1.0, 0.0] },
    CubeVertex { pos: [0.5, 0.5, 0.5], norm: [0.0, 1.0, 0.0] },
    CubeVertex { pos: [0.5, 0.5, -0.5], norm: [0.0, 1.0, 0.0] },
    CubeVertex { pos: [-0.5, 0.5, 0.5], norm: [0.0, 1.0, 0.0] },
    CubeVertex { pos: [0.5, 0.5, -0.5], norm: [0.0, 1.0, 0.0] },
    CubeVertex { pos: [-0.5, 0.5, -0.5], norm: [0.0, 1.0, 0.0] },
    // -Y
    CubeVertex { pos: [-0.5, -0.5, -0.5], norm: [0.0, -1.0, 0.0] },
    CubeVertex { pos: [0.5, -0.5, -0.5], norm: [0.0, -1.0, 0.0] },
    CubeVertex { pos: [0.5, -0.5, 0.5], norm: [0.0, -1.0, 0.0] },
    CubeVertex { pos: [-0.5, -0.5, -0.5], norm: [0.0, -1.0, 0.0] },
    CubeVertex { pos: [0.5, -0.5, 0.5], norm: [0.0, -1.0, 0.0] },
    CubeVertex { pos: [-0.5, -0.5, 0.5], norm: [0.0, -1.0, 0.0] },
];

pub fn camera_preset(name: &str) -> (Vec3, Vec3) {
    match name {
        "cruise-runway" => (Vec3::new(760.0, 38.0, -295.0), Vec3::new(925.0, 6.0, -420.0)),
        "harbour-skyline" => (Vec3::new(-40.0, 74.0, -320.0), Vec3::new(-110.0, 26.0, 140.0)),
        _ => (Vec3::new(592.0, 28.0, -610.0), Vec3::new(638.0, 6.5, -692.0)),
    }
}

fn time_preset_params(name: &str) -> ([f32; 4], [f32; 4]) {
    match name {
        "day" => ([0.45, 0.72, 0.52, 0.0], [0.0, 0.0, 0.35, 0.0]),
        "night" => ([-0.35, 0.20, -0.80, 0.96], [0.08, 0.0, 0.38, 0.25]),
        _ => ([0.62, 0.28, -0.73, 0.14], [0.88, 0.0, 0.44, 0.08]), // warm golden twilight
    }
}

struct PhotoGpuDraw {
    vbuf: wgpu::Buffer,
    count: u32,
    bg: wgpu::BindGroup,
}

struct GpuPipelines {
    uniform_buf: wgpu::Buffer,
    bind_group: wgpu::BindGroup,
    sky_pipe: wgpu::RenderPipeline,
    water_pipe: wgpu::RenderPipeline,
    bld_pipe: wgpu::RenderPipeline,
    lm_pipe: wgpu::RenderPipeline,
    photo_pipe: wgpu::RenderPipeline,
    cube_buf: wgpu::Buffer,
    bld_inst_buf: wgpu::Buffer,
    bld_count: u32,
    lm_buf: wgpu::Buffer,
    lm_count: u32,
    photo_draws: Vec<PhotoGpuDraw>,
}

fn build_pipelines(
    device: &wgpu::Device,
    queue: &wgpu::Queue,
    format: wgpu::TextureFormat,
    sample_count: u32,
    pack: &LoadedWorldPack,
) -> GpuPipelines {
    let uniform_buf = device.create_buffer(&wgpu::BufferDescriptor {
        label: Some("FrameUniforms"),
        size: std::mem::size_of::<FrameUniforms>() as u64,
        usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
        mapped_at_creation: false,
    });

    let bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
        label: Some("FrameBGL"),
        entries: &[wgpu::BindGroupLayoutEntry {
            binding: 0,
            visibility: wgpu::ShaderStages::VERTEX_FRAGMENT,
            ty: wgpu::BindingType::Buffer {
                ty: wgpu::BufferBindingType::Uniform,
                has_dynamic_offset: false,
                min_binding_size: None,
            },
            count: None,
        }],
    });
    let bind_group = device.create_bind_group(&wgpu::BindGroupDescriptor {
        label: Some("FrameBG"),
        layout: &bgl,
        entries: &[wgpu::BindGroupEntry {
            binding: 0,
            resource: uniform_buf.as_entire_binding(),
        }],
    });
    let layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
        label: Some("FrameLayout"),
        bind_group_layouts: &[&bgl],
        push_constant_ranges: &[],
    });

    let make_pipe = |label: &str,
                     wgsl: &str,
                     buffers: &[wgpu::VertexBufferLayout<'_>],
                     depth_write: bool| {
        let shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some(label),
            source: wgpu::ShaderSource::Wgsl(wgsl.into()),
        });
        device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some(label),
            layout: Some(&layout),
            vertex: wgpu::VertexState {
                module: &shader,
                entry_point: Some("vs_main"),
                buffers,
                compilation_options: wgpu::PipelineCompilationOptions::default(),
            },
            fragment: Some(wgpu::FragmentState {
                module: &shader,
                entry_point: Some("fs_main"),
                targets: &[Some(wgpu::ColorTargetState {
                    format,
                    blend: Some(wgpu::BlendState::REPLACE),
                    write_mask: wgpu::ColorWrites::ALL,
                })],
                compilation_options: wgpu::PipelineCompilationOptions::default(),
            }),
            primitive: wgpu::PrimitiveState {
                topology: wgpu::PrimitiveTopology::TriangleList,
                strip_index_format: None,
                front_face: wgpu::FrontFace::Ccw,
                cull_mode: None,
                polygon_mode: wgpu::PolygonMode::Fill,
                unclipped_depth: false,
                conservative: false,
            },
            depth_stencil: Some(wgpu::DepthStencilState {
                format: wgpu::TextureFormat::Depth32Float,
                depth_write_enabled: depth_write,
                depth_compare: if depth_write {
                    wgpu::CompareFunction::Less
                } else {
                    wgpu::CompareFunction::LessEqual
                },
                stencil: wgpu::StencilState::default(),
                bias: wgpu::DepthBiasState::default(),
            }),
            multisample: wgpu::MultisampleState {
                count: sample_count,
                mask: !0,
                alpha_to_coverage_enabled: false,
            },
            multiview: None,
            cache: None,
        })
    };

    let sky_wgsl = compose_sky_shader();
    let water_wgsl = compose_water_shader();
    let bld_wgsl = compose_building_shader();
    let lm_wgsl = compose_landmark_shader();

    let sky_pipe = make_pipe("SkyPipe", &sky_wgsl, &[], false);
    let water_pipe = make_pipe("WaterPipe", &water_wgsl, &[], true);

    let cube_attrs = [
        wgpu::VertexAttribute { offset: 0, shader_location: 0, format: wgpu::VertexFormat::Float32x3 },
        wgpu::VertexAttribute { offset: 12, shader_location: 1, format: wgpu::VertexFormat::Float32x3 },
    ];
    let inst_attrs = [
        wgpu::VertexAttribute { offset: 0, shader_location: 2, format: wgpu::VertexFormat::Float32x4 },
        wgpu::VertexAttribute { offset: 16, shader_location: 3, format: wgpu::VertexFormat::Float32x4 },
    ];
    let bld_pipe = make_pipe(
        "BuildingPipe",
        &bld_wgsl,
        &[
            wgpu::VertexBufferLayout {
                array_stride: std::mem::size_of::<CubeVertex>() as u64,
                step_mode: wgpu::VertexStepMode::Vertex,
                attributes: &cube_attrs,
            },
            wgpu::VertexBufferLayout {
                array_stride: std::mem::size_of::<BuildingInstance>() as u64,
                step_mode: wgpu::VertexStepMode::Instance,
                attributes: &inst_attrs,
            },
        ],
        true,
    );

    let lm_attrs = [
        wgpu::VertexAttribute { offset: 0, shader_location: 0, format: wgpu::VertexFormat::Float32x4 },
        wgpu::VertexAttribute { offset: 16, shader_location: 1, format: wgpu::VertexFormat::Float32x4 },
        wgpu::VertexAttribute { offset: 32, shader_location: 2, format: wgpu::VertexFormat::Float32x4 },
        wgpu::VertexAttribute { offset: 48, shader_location: 3, format: wgpu::VertexFormat::Float32x4 },
    ];
    let lm_pipe = make_pipe(
        "LandmarkPipe",
        &lm_wgsl,
        &[wgpu::VertexBufferLayout {
            array_stride: std::mem::size_of::<LandmarkVertex>() as u64,
            step_mode: wgpu::VertexStepMode::Vertex,
            attributes: &lm_attrs,
        }],
        true,
    );

    let cube_buf = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
        label: Some("CubeVerts"),
        contents: bytemuck::cast_slice(&CUBE_VERTS),
        usage: wgpu::BufferUsages::VERTEX,
    });
    let bld_data: &[BuildingInstance] = if pack.buildings.is_empty() {
        &[BuildingInstance { center_ground: [0.0; 4], size_pad: [0.0; 4] }]
    } else {
        &pack.buildings
    };
    let bld_inst_buf = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
        label: Some("BuildingInstances"),
        contents: bytemuck::cast_slice(bld_data),
        usage: wgpu::BufferUsages::VERTEX,
    });
    let lm_data: &[LandmarkVertex] = if pack.landmark_verts.is_empty() {
        &[LandmarkVertex { pos: [0.0; 3], _p0: 0.0, normal: [0.0, 1.0, 0.0], _p1: 0.5, color: [1.0; 4], emissive: [0.0; 4] }]
    } else {
        &pack.landmark_verts
    };
    let lm_buf = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
        label: Some("LandmarkVerts"),
        contents: bytemuck::cast_slice(lm_data),
        usage: wgpu::BufferUsages::VERTEX,
    });

    let photo_bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
        label: Some("PhotoTexBGL"),
        entries: &[
            wgpu::BindGroupLayoutEntry {
                binding: 0,
                visibility: wgpu::ShaderStages::FRAGMENT,
                ty: wgpu::BindingType::Texture {
                    sample_type: wgpu::TextureSampleType::Float { filterable: true },
                    view_dimension: wgpu::TextureViewDimension::D2,
                    multisampled: false,
                },
                count: None,
            },
            wgpu::BindGroupLayoutEntry {
                binding: 1,
                visibility: wgpu::ShaderStages::FRAGMENT,
                ty: wgpu::BindingType::Sampler(wgpu::SamplerBindingType::Filtering),
                count: None,
            },
        ],
    });
    let photo_layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
        label: Some("PhotoLayout"),
        bind_group_layouts: &[&bgl, &photo_bgl],
        push_constant_ranges: &[],
    });
    let photo_wgsl = compose_hk3d_photo_shader();
    let photo_shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
        label: Some("PhotoPipe"),
        source: wgpu::ShaderSource::Wgsl(photo_wgsl.into()),
    });
    let photo_attrs = [
        wgpu::VertexAttribute { offset: 0, shader_location: 0, format: wgpu::VertexFormat::Float32x3 },
        wgpu::VertexAttribute { offset: 12, shader_location: 1, format: wgpu::VertexFormat::Float32x3 },
        wgpu::VertexAttribute { offset: 24, shader_location: 2, format: wgpu::VertexFormat::Float32x2 },
    ];
    let photo_pipe = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
        label: Some("PhotoPipe"),
        layout: Some(&photo_layout),
        vertex: wgpu::VertexState {
            module: &photo_shader,
            entry_point: Some("vs_main"),
            buffers: &[wgpu::VertexBufferLayout {
                array_stride: std::mem::size_of::<PhotoVertex>() as u64,
                step_mode: wgpu::VertexStepMode::Vertex,
                attributes: &photo_attrs,
            }],
            compilation_options: wgpu::PipelineCompilationOptions::default(),
        },
        fragment: Some(wgpu::FragmentState {
            module: &photo_shader,
            entry_point: Some("fs_main"),
            targets: &[Some(wgpu::ColorTargetState {
                format,
                blend: Some(wgpu::BlendState::REPLACE),
                write_mask: wgpu::ColorWrites::ALL,
            })],
            compilation_options: wgpu::PipelineCompilationOptions::default(),
        }),
        primitive: wgpu::PrimitiveState {
            topology: wgpu::PrimitiveTopology::TriangleList,
            strip_index_format: None,
            front_face: wgpu::FrontFace::Ccw,
            cull_mode: None,
            polygon_mode: wgpu::PolygonMode::Fill,
            unclipped_depth: false,
            conservative: false,
        },
        depth_stencil: Some(wgpu::DepthStencilState {
            format: wgpu::TextureFormat::Depth32Float,
            depth_write_enabled: true,
            depth_compare: wgpu::CompareFunction::Less,
            stencil: wgpu::StencilState::default(),
            bias: wgpu::DepthBiasState::default(),
        }),
        multisample: wgpu::MultisampleState {
            count: sample_count,
            mask: !0,
            alpha_to_coverage_enabled: false,
        },
        multiview: None,
        cache: None,
    });

    let photo_sampler = device.create_sampler(&wgpu::SamplerDescriptor {
        label: Some("PhotoSampler"),
        address_mode_u: wgpu::AddressMode::ClampToEdge,
        address_mode_v: wgpu::AddressMode::ClampToEdge,
        mag_filter: wgpu::FilterMode::Linear,
        min_filter: wgpu::FilterMode::Linear,
        mipmap_filter: wgpu::FilterMode::Linear,
        anisotropy_clamp: 4,
        ..Default::default()
    });
    let mut photo_draws = Vec::with_capacity(pack.photo_batches.len());
    for batch in &pack.photo_batches {
        let tex = device.create_texture_with_data(
            queue,
            &wgpu::TextureDescriptor {
                label: Some("HK3DPhotoTex"),
                size: wgpu::Extent3d {
                    width: batch.tex_w.max(1),
                    height: batch.tex_h.max(1),
                    depth_or_array_layers: 1,
                },
                mip_level_count: 1,
                sample_count: 1,
                dimension: wgpu::TextureDimension::D2,
                format: wgpu::TextureFormat::Rgba8UnormSrgb,
                usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
                view_formats: &[],
            },
            wgpu::util::TextureDataOrder::LayerMajor,
            &batch.tex_rgba,
        );
        let tv = tex.create_view(&wgpu::TextureViewDescriptor::default());
        let bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("PhotoTexBG"),
            layout: &photo_bgl,
            entries: &[
                wgpu::BindGroupEntry { binding: 0, resource: wgpu::BindingResource::TextureView(&tv) },
                wgpu::BindGroupEntry { binding: 1, resource: wgpu::BindingResource::Sampler(&photo_sampler) },
            ],
        });
        let vbuf = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("PhotoVerts"),
            contents: bytemuck::cast_slice(&batch.verts),
            usage: wgpu::BufferUsages::VERTEX,
        });
        photo_draws.push(PhotoGpuDraw { vbuf, count: batch.verts.len() as u32, bg });
    }

    GpuPipelines {
        uniform_buf,
        bind_group,
        sky_pipe,
        water_pipe,
        bld_pipe,
        lm_pipe,
        photo_pipe,
        cube_buf,
        bld_inst_buf,
        bld_count: pack.buildings.len() as u32,
        lm_buf,
        lm_count: pack.landmark_verts.len() as u32,
        photo_draws,
    }
}

struct SceneView<'a> {
    eye: Vec3,
    target: Vec3,
    width: u32,
    height: u32,
    time_sec: f32,
    time_preset: &'a str,
}

fn encode_scene(
    queue: &wgpu::Queue,
    encoder: &mut wgpu::CommandEncoder,
    color_view: &wgpu::TextureView,
    resolve_view: Option<&wgpu::TextureView>,
    depth_view: &wgpu::TextureView,
    pipes: &GpuPipelines,
    sv: &SceneView<'_>,
) {
    let aspect = (sv.width.max(1) as f32) / (sv.height.max(1) as f32);
    let proj = Mat4::perspective_rh(52.0_f32.to_radians(), aspect, 0.5, 4800.0);
    let view = Mat4::look_at_rh(sv.eye, sv.target, Vec3::Y);
    let vp = proj * view;
    let inv_vp = vp.inverse();
    let (sun_dir, atmosphere) = time_preset_params(sv.time_preset);

    let u = FrameUniforms {
        view_proj: vp.to_cols_array_2d(),
        inv_view_proj: inv_vp.to_cols_array_2d(),
        eye_pos: [sv.eye.x, sv.eye.y, sv.eye.z, sv.time_sec],
        sun_dir,
        atmosphere,
    };
    queue.write_buffer(&pipes.uniform_buf, 0, bytemuck::bytes_of(&u));

    let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
        label: Some("MainPass"),
        color_attachments: &[Some(wgpu::RenderPassColorAttachment {
            view: color_view,
            resolve_target: resolve_view,
            ops: wgpu::Operations {
                load: wgpu::LoadOp::Clear(wgpu::Color { r: 0.04, g: 0.06, b: 0.12, a: 1.0 }),
                store: wgpu::StoreOp::Store,
            },
        })],
        depth_stencil_attachment: Some(wgpu::RenderPassDepthStencilAttachment {
            view: depth_view,
            depth_ops: Some(wgpu::Operations {
                load: wgpu::LoadOp::Clear(1.0),
                store: wgpu::StoreOp::Store,
            }),
            stencil_ops: None,
        }),
        timestamp_writes: None,
        occlusion_query_set: None,
    });
    pass.set_bind_group(0, &pipes.bind_group, &[]);
    pass.set_pipeline(&pipes.sky_pipe);
    pass.draw(0..3, 0..1);
    pass.set_pipeline(&pipes.water_pipe);
    pass.draw(0..6, 0..1);
    if !pipes.photo_draws.is_empty() {
        pass.set_pipeline(&pipes.photo_pipe);
        for d in &pipes.photo_draws {
            pass.set_bind_group(1, &d.bg, &[]);
            pass.set_vertex_buffer(0, d.vbuf.slice(..));
            pass.draw(0..d.count, 0..1);
        }
    } else {
        if pipes.bld_count > 0 {
            pass.set_pipeline(&pipes.bld_pipe);
            pass.set_vertex_buffer(0, pipes.cube_buf.slice(..));
            pass.set_vertex_buffer(1, pipes.bld_inst_buf.slice(..));
            pass.draw(0..36, 0..pipes.bld_count);
        }
        if pipes.lm_count > 0 {
            pass.set_pipeline(&pipes.lm_pipe);
            pass.set_vertex_buffer(0, pipes.lm_buf.slice(..));
            pass.draw(0..pipes.lm_count, 0..1);
        }
    }
}

pub fn render_screenshot(
    pack: &LoadedWorldPack,
    out_path: &Path,
    camera: &str,
    time_preset: &str,
    width: u32,
    height: u32,
) -> Result<(), String> {
    let instance = wgpu::Instance::new(&wgpu::InstanceDescriptor {
        backends: wgpu::Backends::METAL,
        ..Default::default()
    });
    let adapter = pollster::block_on(instance.request_adapter(&wgpu::RequestAdapterOptions {
        power_preference: wgpu::PowerPreference::HighPerformance,
        force_fallback_adapter: false,
        compatible_surface: None,
    }))
    .ok_or_else(|| "no Metal wgpu adapter available".to_string())?;
    let info = adapter.get_info();
    let (device, queue) = pollster::block_on(adapter.request_device(
        &wgpu::DeviceDescriptor {
            label: Some("NativeMetalDevice"),
            required_features: wgpu::Features::empty(),
            required_limits: wgpu::Limits::default(),
            memory_hints: wgpu::MemoryHints::Performance,
        },
        None,
    ))
    .map_err(|e| format!("request_device failed: {e}"))?;

    let format = wgpu::TextureFormat::Rgba8UnormSrgb;
    let msaa_samples = 4u32;
    let msaa_tex = device.create_texture(&wgpu::TextureDescriptor {
        label: Some("OffscreenMsaa4K"),
        size: wgpu::Extent3d { width, height, depth_or_array_layers: 1 },
        mip_level_count: 1,
        sample_count: msaa_samples,
        dimension: wgpu::TextureDimension::D2,
        format,
        usage: wgpu::TextureUsages::RENDER_ATTACHMENT,
        view_formats: &[],
    });
    let color_tex = device.create_texture(&wgpu::TextureDescriptor {
        label: Some("OffscreenColor4K"),
        size: wgpu::Extent3d { width, height, depth_or_array_layers: 1 },
        mip_level_count: 1,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D2,
        format,
        usage: wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::COPY_SRC,
        view_formats: &[],
    });
    let depth_tex = device.create_texture(&wgpu::TextureDescriptor {
        label: Some("OffscreenDepth4K"),
        size: wgpu::Extent3d { width, height, depth_or_array_layers: 1 },
        mip_level_count: 1,
        sample_count: msaa_samples,
        dimension: wgpu::TextureDimension::D2,
        format: wgpu::TextureFormat::Depth32Float,
        usage: wgpu::TextureUsages::RENDER_ATTACHMENT,
        view_formats: &[],
    });
    let msaa_view = msaa_tex.create_view(&wgpu::TextureViewDescriptor::default());
    let color_view = color_tex.create_view(&wgpu::TextureViewDescriptor::default());
    let depth_view = depth_tex.create_view(&wgpu::TextureViewDescriptor::default());
    let pipes = build_pipelines(&device, &queue, format, msaa_samples, pack);

    let (eye, target) = camera_preset(camera);
    let align = wgpu::COPY_BYTES_PER_ROW_ALIGNMENT;
    let unpadded = width * 4;
    let padded = unpadded.div_ceil(align) * align;
    let read_buf = device.create_buffer(&wgpu::BufferDescriptor {
        label: Some("Readback4K"),
        size: (padded as u64) * (height as u64),
        usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ,
        mapped_at_creation: false,
    });

    let t0 = Instant::now();
    let mut encoder = device.create_command_encoder(&wgpu::CommandEncoderDescriptor {
        label: Some("ScreenshotEncoder"),
    });
    encode_scene(
        &queue,
        &mut encoder,
        &msaa_view,
        Some(&color_view),
        &depth_view,
        &pipes,
        &SceneView { eye, target, width, height, time_sec: 12.0, time_preset },
    );
    encoder.copy_texture_to_buffer(
        wgpu::TexelCopyTextureInfo {
            texture: &color_tex,
            mip_level: 0,
            origin: wgpu::Origin3d::ZERO,
            aspect: wgpu::TextureAspect::All,
        },
        wgpu::TexelCopyBufferInfo {
            buffer: &read_buf,
            layout: wgpu::TexelCopyBufferLayout {
                offset: 0,
                bytes_per_row: Some(padded),
                rows_per_image: Some(height),
            },
        },
        wgpu::Extent3d { width, height, depth_or_array_layers: 1 },
    );
    queue.submit(Some(encoder.finish()));

    let slice = read_buf.slice(..);
    let (tx, rx) = std::sync::mpsc::channel();
    slice.map_async(wgpu::MapMode::Read, move |res| {
        let _ = tx.send(res);
    });
    device.poll(wgpu::Maintain::Wait);
    rx.recv()
        .map_err(|e| format!("readback channel error: {e}"))?
        .map_err(|e| format!("buffer map failed: {e}"))?;

    let mapped = slice.get_mapped_range();
    let mut rgba = Vec::with_capacity((unpadded as usize) * (height as usize));
    for y in 0..height {
        let start = (y as usize) * (padded as usize);
        let end = start + (unpadded as usize);
        rgba.extend_from_slice(&mapped[start..end]);
    }
    drop(mapped);
    read_buf.unmap();
    let elapsed_ms = t0.elapsed().as_secs_f64() * 1000.0;

    if let Some(parent) = out_path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| format!("mkdir failed: {e}"))?;
    }
    let img: ImageBuffer<Rgba<u8>, Vec<u8>> = ImageBuffer::from_raw(width, height, rgba)
        .ok_or_else(|| "failed to build RGBA image buffer".to_string())?;
    img.save(out_path)
        .map_err(|e| format!("failed to save PNG {}: {e}", out_path.display()))?;

    let photo_verts: usize = pack.photo_batches.iter().map(|b| b.verts.len()).sum();
    println!(
        "{{\"ok\":true,\"adapter\":\"{}\",\"backend\":\"{:?}\",\"msaa\":4,\"width\":{},\"height\":{},\"bounds\":[{},{},{},{}],\"tiles\":{},\"photoBatches\":{},\"photoTris\":{},\"landmarks\":{},\"buildings\":{},\"renderMs\":{:.2},\"out\":\"{}\"}}",
        info.name,
        info.backend,
        width,
        height,
        pack.bounds.west,
        pack.bounds.east,
        pack.bounds.north,
        pack.bounds.south,
        pack.tile_count,
        pack.photo_batches.len(),
        photo_verts / 3,
        pack.landmark_count,
        pack.buildings.len(),
        elapsed_ms,
        out_path.display()
    );
    Ok(())
}

struct InteractiveApp<'a> {
    pack: &'a LoadedWorldPack,
    window: Option<Arc<Window>>,
    surface: Option<wgpu::Surface<'static>>,
    config: Option<wgpu::SurfaceConfiguration>,
    device: Option<wgpu::Device>,
    queue: Option<wgpu::Queue>,
    depth_view: Option<wgpu::TextureView>,
    pipes: Option<GpuPipelines>,
    eye: Vec3,
    target: Vec3,
    time_preset: &'static str,
    started: Instant,
}

impl ApplicationHandler for InteractiveApp<'_> {
    fn resumed(&mut self, event_loop: &ActiveEventLoop) {
        if self.window.is_some() {
            return;
        }
        let attrs = WindowAttributes::default()
            .with_title("SD Gundam HK Metro — Native Rust wgpu (Metal)");
        let Ok(win) = event_loop.create_window(attrs) else { return };
        let win = Arc::new(win);
        let size = win.inner_size();
        let instance = wgpu::Instance::new(&wgpu::InstanceDescriptor {
            backends: wgpu::Backends::METAL,
            ..Default::default()
        });
        let Ok(surface) = instance.create_surface(win.clone()) else { return };
        let Some(adapter) = pollster::block_on(instance.request_adapter(&wgpu::RequestAdapterOptions {
            power_preference: wgpu::PowerPreference::HighPerformance,
            force_fallback_adapter: false,
            compatible_surface: Some(&surface),
        })) else { return };
        let Ok((device, queue)) = pollster::block_on(adapter.request_device(&wgpu::DeviceDescriptor::default(), None)) else { return };
        let caps = surface.get_capabilities(&adapter);
        let Some(format) = caps.formats.first().copied() else { return };
        let config = wgpu::SurfaceConfiguration {
            usage: wgpu::TextureUsages::RENDER_ATTACHMENT,
            format,
            width: size.width.max(1),
            height: size.height.max(1),
            present_mode: wgpu::PresentMode::Fifo,
            alpha_mode: wgpu::CompositeAlphaMode::Auto,
            view_formats: vec![],
            desired_maximum_frame_latency: 2,
        };
        surface.configure(&device, &config);
        let depth_tex = device.create_texture(&wgpu::TextureDescriptor {
            label: Some("Depth"),
            size: wgpu::Extent3d { width: config.width, height: config.height, depth_or_array_layers: 1 },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: wgpu::TextureFormat::Depth32Float,
            usage: wgpu::TextureUsages::RENDER_ATTACHMENT,
            view_formats: &[],
        });
        self.depth_view = Some(depth_tex.create_view(&wgpu::TextureViewDescriptor::default()));
        self.pipes = Some(build_pipelines(&device, &queue, format, 1, self.pack));
        self.device = Some(device);
        self.queue = Some(queue);
        self.config = Some(config);
        self.surface = Some(surface);
        self.window = Some(win);
    }

    fn window_event(&mut self, event_loop: &ActiveEventLoop, _id: WindowId, event: WindowEvent) {
        match event {
            WindowEvent::CloseRequested => event_loop.exit(),
            WindowEvent::KeyboardInput { event, .. } if event.state == ElementState::Pressed => {
                if let PhysicalKey::Code(code) = event.physical_key {
                    let fwd = (self.target - self.eye).normalize_or_zero();
                    let right = fwd.cross(Vec3::Y).normalize_or_zero();
                    match code {
                        KeyCode::Escape => event_loop.exit(),
                        KeyCode::KeyW | KeyCode::ArrowUp => { self.eye += fwd * 18.0; self.target += fwd * 18.0; }
                        KeyCode::KeyS | KeyCode::ArrowDown => { self.eye -= fwd * 18.0; self.target -= fwd * 18.0; }
                        KeyCode::KeyD | KeyCode::ArrowRight => { self.eye += right * 18.0; self.target += right * 18.0; }
                        KeyCode::KeyA | KeyCode::ArrowLeft => { self.eye -= right * 18.0; self.target -= right * 18.0; }
                        KeyCode::KeyE => { self.eye.y += 10.0; self.target.y += 10.0; }
                        KeyCode::KeyQ => { self.eye.y -= 10.0; self.target.y -= 10.0; }
                        KeyCode::Digit1 => { let (e, t) = camera_preset("kaitak-hero"); self.eye = e; self.target = t; }
                        KeyCode::Digit2 => { let (e, t) = camera_preset("cruise-runway"); self.eye = e; self.target = t; }
                        KeyCode::Digit3 => { let (e, t) = camera_preset("harbour-skyline"); self.eye = e; self.target = t; }
                        KeyCode::Space => {
                            self.time_preset = match self.time_preset {
                                "golden" => "night",
                                "night" => "day",
                                _ => "golden",
                            };
                        }
                        _ => {}
                    }
                }
            }
            WindowEvent::RedrawRequested => {
                let (Some(surface), Some(device), Some(queue), Some(config), Some(depth_view), Some(pipes)) = (
                    &self.surface, &self.device, &self.queue, &self.config, &self.depth_view, &self.pipes,
                ) else { return };
                let Ok(frame) = surface.get_current_texture() else { return };
                let view = frame.texture.create_view(&wgpu::TextureViewDescriptor::default());
                let mut encoder = device.create_command_encoder(&wgpu::CommandEncoderDescriptor { label: Some("WinEncoder") });
                encode_scene(
                    queue,
                    &mut encoder,
                    &view,
                    None,
                    depth_view,
                    pipes,
                    &SceneView {
                        eye: self.eye,
                        target: self.target,
                        width: config.width,
                        height: config.height,
                        time_sec: self.started.elapsed().as_secs_f32(),
                        time_preset: self.time_preset,
                    },
                );
                queue.submit(Some(encoder.finish()));
                frame.present();
            }
            _ => {}
        }
    }

    fn about_to_wait(&mut self, _event_loop: &ActiveEventLoop) {
        if let Some(w) = &self.window {
            w.request_redraw();
        }
    }
}

pub fn run_windowed(pack: &LoadedWorldPack, camera: &str) -> Result<(), String> {
    let event_loop = EventLoop::new().map_err(|e| format!("EventLoop init failed: {e}"))?;
    let (eye, target) = camera_preset(camera);
    let mut app = InteractiveApp {
        pack,
        window: None,
        surface: None,
        config: None,
        device: None,
        queue: None,
        depth_view: None,
        pipes: None,
        eye,
        target,
        time_preset: "golden",
        started: Instant::now(),
    };
    event_loop.run_app(&mut app).map_err(|e| format!("EventLoop error: {e}"))
}
