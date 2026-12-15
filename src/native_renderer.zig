//! Native Markdown and highlighted source fragments. Each successful render
//! returns a slice owned by the caller and freed with the supplied allocator.
const core = @import("core");

pub const version = @import("renderer_build").version;
pub const RenderError = core.RenderError;
pub const RenderOptions = core.RenderOptions;
pub const MathMacroDefinition = core.MathMacroDefinition;

pub const renderAlloc = core.renderAlloc;
pub const renderAllocOptions = core.renderAllocOptions;
pub const renderSourceAlloc = core.renderSourceAlloc;
