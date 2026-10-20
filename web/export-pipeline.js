// Render one frame ahead while the previous frame is being uploaded/encoded.
// Only one upload is in flight: preserve order and bound full-resolution memory.
export async function renderFrames({count,render,send,cancelled=()=>false,progress=()=>{}}) {
  let pending=null;
  async function flush() {
    if(!pending)return;
    const result=await pending;pending=null;
    if(result.error)throw result.error;
    progress(result.frame+1);
  }
  try {
    for(let frame=0;frame<count;frame++){
      if(cancelled())break;
      const payload=await render(frame);
      await flush();
      if(cancelled())break;
      // Observe rejection immediately, even while rendering the next frame.
      pending=Promise.resolve().then(()=>send(frame,payload)).then(()=>({frame}),error=>({error}));
    }
  }finally{
    await flush();
  }
}
