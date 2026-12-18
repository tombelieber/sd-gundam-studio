function element(tag,props,text,...children){
  const node=Object.assign(document.createElement(tag),props)
  if(text)node.textContent=text
  node.append(...children)
  return node
}
const button=(id,className,text,onclick,type='button')=>element('button',{id,type,className,onclick},text)

export function mountLogin(body,t,tools){
  let busy=false
  const error=element('p',{id:'authError',role:'alert'})
  const login=t('Sign in with passkey','用通行密鑰登入')
  const setup=t('Create a pilot','建立機師帳戶')
  async function invoke(active,action,name){
    if(busy)return
    busy=true
    error.textContent=''
    const label=active.textContent
    const controls=body.parentElement.querySelectorAll('button,input')
    for(const control of controls)control.disabled=true
    active.setAttribute('aria-busy','true')
    active.textContent=t('Confirm on your device','請喺裝置確認')
    try{
      error.textContent=await tools.run(action,name)||''
    }finally{
      busy=false
      if(active.isConnected){
        for(const control of controls)control.disabled=false
        active.removeAttribute('aria-busy')
        active.textContent=label
        active.focus({preventScroll:true})
      }
    }
  }
  function showGuest(){
    tools.heading(t('Sign in','登入'))
    error.textContent=''
    const sign=button('signIn','primary',login,()=>invoke(sign,'login'))
    body.replaceChildren(element('p',{},tools.reason),error,sign,button('createPilot','ghost',setup,showRegister))
    sign.focus({preventScroll:true})
  }
  function showRegister(event){
    tools.heading(setup)
    error.textContent=''
    const info=t('Save a passkey on your device. Other players will see your pilot name.',
      '通行密鑰會儲存喺你嘅裝置。其他玩家可以見到你嘅機師名稱。')
    const input=element('input',{
      id:'playerName',type:'text',maxLength:32,required:true,dir:'auto',spellcheck:false,
      autocomplete:'off',enterKeyHint:'done',value:tools.name
    })
    input.setAttribute('aria-describedby','nameHelp')
    const submit=button('registerPilot','primary',t('Create passkey','建立通行密鑰'),null,'submit')
    const form=element('form',{},'',
      element('label',{htmlFor:'playerName'},t('Pilot name','機師名稱')),input,
      element('p',{id:'nameHelp',className:'auth-help'},t('Up to 16 characters','最多 16 個字')),submit)
    form.onsubmit=e=>{
      e.preventDefault()
      invoke(submit,'register',input.value.normalize('NFKC').trim())
    }
    body.replaceChildren(element('p',{},info),error,form,
      button('loginInstead','ghost',t('Back to sign in','返回登入'),showGuest))
    if(event.pointerType!=='touch'&&matchMedia('(pointer:fine)').matches){input.focus();input.select()}
    else submit.focus({preventScroll:true})
  }
  showGuest()
  error.textContent=tools.warning
}
