import { describe, expect, it } from 'vitest'
import { imageDisplayName, imageSrcToPath } from '@shared/image'
import { parseImageMarkdown } from '@renderer/image/parse'

describe('parseImageMarkdown', () => {
  it('识别整段就是一张图片的 Markdown', () => {
    expect(parseImageMarkdown('![截图](./assets/a.png)')).toEqual({
      alt: '截图',
      src: './assets/a.png'
    })
    expect(parseImageMarkdown('![](a.png)')).toEqual({ alt: '', src: 'a.png' })
  })

  it('允许尖括号、标题和多余空白', () => {
    expect(parseImageMarkdown('![a]( <b c.png> "标题" )')).toEqual({ alt: 'a', src: 'b c.png' })
    expect(parseImageMarkdown("  ![a](x.png 't')  ")).toEqual({ alt: 'a', src: 'x.png' })
    expect(parseImageMarkdown('![a](https://e.com/x.png)')).toEqual({
      alt: 'a',
      src: 'https://e.com/x.png'
    })
  })

  it('普通文本、多行、夹带文字都不算', () => {
    expect(parseImageMarkdown('普通文字')).toBeNull()
    expect(parseImageMarkdown('看这张 ![a](x.png)')).toBeNull()
    expect(parseImageMarkdown('![a](x.png) 后面的说明')).toBeNull()
    expect(parseImageMarkdown('第一行\n![a](x.png)')).toBeNull()
    expect(parseImageMarkdown('![a]()')).toBeNull()
    expect(parseImageMarkdown('[a](x.png)')).toBeNull()
  })

  it('过长的文本直接拒绝（避免误判整篇文档）', () => {
    expect(parseImageMarkdown(`![a](${'x'.repeat(5000)}.png)`)).toBeNull()
  })
})

describe('imageSrcToPath', () => {
  it('md-asset 协议还原出绝对路径', () => {
    const src = `md-asset://local/?p=${encodeURIComponent('C:\\docs\\pic 1.png')}`
    expect(imageSrcToPath(src)).toBe('C:\\docs\\pic 1.png')
  })

  it('file:// 协议还原成 Windows 路径', () => {
    expect(imageSrcToPath('file:///C:/docs/a.png')).toBe('C:\\docs\\a.png')
    expect(imageSrcToPath('file:///C:/docs/a%20b.png')).toBe('C:\\docs\\a b.png')
  })

  it('本身就是绝对路径时原样返回', () => {
    expect(imageSrcToPath('C:\\docs\\a.png')).toBe('C:\\docs\\a.png')
    expect(imageSrcToPath('\\\\server\\share\\a.png')).toBe('\\\\server\\share\\a.png')
  })

  it('远程与内嵌图片没有本地路径', () => {
    expect(imageSrcToPath('https://example.com/a.png')).toBeNull()
    expect(imageSrcToPath('data:image/png;base64,AAAA')).toBeNull()
    expect(imageSrcToPath('')).toBeNull()
  })
})

describe('imageDisplayName', () => {
  it('本地图片取文件名', () => {
    expect(imageDisplayName(`md-asset://local/?p=${encodeURIComponent('C:\\d\\shot.png')}`)).toBe(
      'shot.png'
    )
  })

  it('远程图片取最后一段', () => {
    expect(imageDisplayName('https://e.com/a/b/shot.png?x=1')).toBe('shot.png')
  })

  it('data URL 给个占位名', () => {
    expect(imageDisplayName('data:image/png;base64,AAAA')).toBe('image')
  })
})
