// The public viewer uses the private build's labels, with local file paths removed.
const dictionary = require('./en.json')

function publicParts({plates, items}) {
  for (const {id,label} of [...plates, ...items]) {
    if (!Object.hasOwn(dictionary,label) || !dictionary[label].trim()) {
      throw Error('Missing English label for '+id+' ('+label+')')
    }
  }
  return {plates:plates.map(({source, ...plate})=>plate),items}
}
module.exports = {publicParts}
