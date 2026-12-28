// Only the approved public aliases, model families and specifications for this edition.
// The alias is not a login or an instruction to connect to a computer.
export const devices = {
  'mac-mini': {
    label:'Mac mini', family:'Mac mini (2024)', model:'Apple M4 · 16 GB', code:'Mac16,10',
    hardware:'Apple M4 · 16 GB', platform:'macOS',
    reference:'https://support.apple.com/zh-cn/102852',
  },
  'harzva': {
    label:'harzva', family:'Windows 11', model:'Ryzen 7 5800H · GTX 1650', code:'',
    hardware:'Windows 11 · GTX 1650', platform:'Windows 11',
  },
  'win-lenovo': {
    label:'win-联想', family:'Lenovo Legion 5 Pro 16ACH6H', model:'Ryzen 7 5800H · RTX 3060 Laptop · 16 GB', code:'82JQ',
    hardware:'Lenovo 82JQ · RTX 3060', platform:'Windows',
    reference:'https://pcsupport.lenovo.com/us/en/products/laptops-and-netbooks/legion-series/legion-5-pro-16ach6h/82jq',
  },
  'linux-4090': {
    label:'linux-4090', family:'Linux 服务器', model:'NVIDIA GeForce RTX 4090', code:'',
    hardware:'Linux · RTX 4090', platform:'Linux',
  },
  'mac-studio': {
    label:'Mac Studio', family:'Mac Studio (2022)', model:'Apple M1 Max · 32 GB', code:'Mac13,1',
    hardware:'Apple M1 Max · 32 GB', platform:'macOS',
    reference:'https://support.apple.com/zh-cn/102231',
  },
};

// Small device drawings use the same view box in the header, comparison and selector.
export function icon(id) {
  const dot=(x,y,r=2)=>`<circle cx="${x}" cy="${y}" r="${r}" fill="var(--violet)" stroke="none"/>`;
  let shape;
  if (id==='mac-mini' || id==='mac-studio') {
    const tall=id==='mac-studio';
    const h=tall?10:17;
    shape=`<path d="M8 ${h+4}q0-3 3-4l7-6q2-1 5-1h22q3 0 5 2l6 5q2 2 2 4v${32-h}q0 5-5 5H13q-5 0-5-5Z"/>
      <path d="M9 ${h+1}q1-2 4-2h40q3 0 4 2M16 ${h+11}h4m4 0h4"/>
      ${tall?'<path d="M38 21h8M16 39h34"/>':'<circle cx="34" cy="28" r="1.3"/><path d="M18 39h30"/>'}
      ${dot(51,h+11,1.55)}`;
  } else if (id==='win-lenovo'||id==='harzva') {
    shape=`<rect x="10" y="5" rx="2.5" width="44" height="29"/>
      <path d="M10 34h44l7 5q0 2-3 2H6q-3 0-3-2Zm16 3h12M21 25l6-6-6-6"/><path stroke="var(--violet)" d="M32 25h10"/>`;
  } else if (id==='linux-4090') {
    shape=`<rect x="8" y="5" width="48" height="15" rx="3"/><rect x="8" y="24" width="48" height="15" rx="3"/>
      <path d="M16 10v5m5-5v5m5-5v5m5-5v5M16 29v5m5-5v5m5-5v5m5-5v5"/>${dot(48,12.5)}${dot(48,31.5)}`;
  } else {
    shape=`<path d="M5 14 32 3l27 11-27 11zM5 22l27 11 27-11"/><path stroke="var(--violet)" d="M5 30l27 11 27-11"/>`;
  }
  return '<svg class="device-ink" viewBox="0 0 64 46" width="64" height="46" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true">'+shape+'</svg>';
}
