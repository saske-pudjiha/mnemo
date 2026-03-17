export function makeId() {
  if (crypto && "randomUUID" in crypto) {
    return crypto.randomUUID()
  }
  return "id_" + Math.random().toString(16).slice(2)
}

export function makeId() {
  if (crypto && "randomUUID" in crypto) {
    return crypto.randomUUID()
  }
  return "id_" + Math.random().toString(16).slice(2)
}

export function orthoFromLast(last, cur){
  const dx = Math.abs(cur.x-last.x)
  const dy = Math.abs(cur.y-last.y)

  if(dx>=dy) return {x:cur.x,y:last.y}
  return {x:last.x,y:cur.y}
}