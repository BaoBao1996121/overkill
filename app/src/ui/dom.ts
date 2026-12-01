export function dom<Tag extends keyof HTMLElementTagNameMap>(
  tag: Tag, className = '', caption = '',
): HTMLElementTagNameMap[Tag] {
  const node = document.createElement(tag)
  node.className = className
  node.textContent = caption
  return node
}

export function button(className: string, caption: string, action: () => void) {
  const node = dom('button', className, caption)
  node.type = 'button'
  node.addEventListener('click', action)
  return node
}
