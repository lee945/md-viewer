import { describe, expect, it } from 'vitest'
import { imageRefsFromSource } from '@renderer/image/list'
import { toAssetUrl } from '@renderer/markdown/paths'

const DOC = 'C:\\docs\\note.md'
const asset = (name: string): string => toAssetUrl(`C:\\docs\\${name}`)

describe('imageRefsFromSource', () => {
  it('按文档顺序列出图片，并把相对路径解析成 md-asset', () => {
    const source = ['# 标题', '', '![一](./a.png)', '文字里 ![二](b.png) 夹一张', ''].join('\n')
    expect(imageRefsFromSource(source, DOC)).toEqual([
      { src: asset('a.png'), alt: '一' },
      { src: asset('b.png'), alt: '二' }
    ])
  })

  it('跳过代码块里当示例写的图片', () => {
    const source = [
      '![真的](./real.png)',
      '```md',
      '![假的](./fake.png)',
      '```',
      '~~~~',
      '![也是假的](./fake2.png)',
      '~~~~',
      '![真的二](./real2.png)'
    ].join('\n')
    expect(imageRefsFromSource(source, DOC).map((item) => item.alt)).toEqual(['真的', '真的二'])
  })

  it('原始 HTML 里的 img 也算', () => {
    const source = [
      '<p><img src="./html.png" alt="h"> 和 <img',
      "  src='./html2.png'></p>",
      '![md](./md.png)'
    ].join('\n')
    expect(imageRefsFromSource(source, DOC).map((item) => item.src)).toEqual([
      asset('html.png'),
      asset('html2.png'),
      asset('md.png')
    ])
  })

  it('远程地址原样保留，标题与尖括号不影响解析', () => {
    const source = ['![远程](https://e.com/a.png)', '![空格]( <b c.png> "标题" )'].join('\n')
    expect(imageRefsFromSource(source, DOC)).toEqual([
      { src: 'https://e.com/a.png', alt: '远程' },
      { src: asset('b c.png'), alt: '空格' }
    ])
  })

  it('没有文档路径时丢掉相对路径，只留绝对地址', () => {
    const source = ['![a](./a.png)', '![b](https://e.com/b.png)'].join('\n')
    expect(imageRefsFromSource(source, null)).toEqual([
      { src: 'https://e.com/b.png', alt: 'b' }
    ])
  })

  it('同一张图片出现两次就是两个位置', () => {
    const source = ['![a](./a.png)', '', '![a](./a.png)'].join('\n')
    expect(imageRefsFromSource(source, DOC)).toHaveLength(2)
  })
})
