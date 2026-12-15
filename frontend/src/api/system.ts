import { api } from './core'

/** 浏览器直传 OSS 的超时；超过后改走服务器中转，避免页面一直卡在上传中。 */
const OSS_DIRECT_TIMEOUT_MS = 30_000

/**
 * 服务器中转上传。浏览器直传依赖 OSS 桶的 CORS 规则，规则缺失、被运营商网络拦截
 * 或移动端网络抖动时 fetch 会直接失败；此时退回后端 `/images/upload`，
 * 由服务端带签名直传 OSS（小程序一直走这条路径）。
 */
async function uploadThroughServer(file: File): Promise<string> {
  try {
    const res = await imageApi.upload(file)
    const url = res.data?.data?.url
    if (!url) throw new Error('服务器未返回图片地址')
    return url
  } catch (e: any) {
    const detail = e?.response?.data?.message || e?.message || '未知错误'
    throw new Error(`图片上传失败: ${detail}`)
  }
}

export const imageApi = {
  upload: (file: File, compress = true) => {
    const fd = new FormData()
    fd.append('file', file)
    return api.post('/images/upload', fd, {
      params: { compress },
      headers: { 'Content-Type': 'multipart/form-data' },
    })
  },
  uploadPolicy: (ext: string) =>
    api.post('/images/upload-policy', null, { params: { ext } }),
  uploadDirect: async (file: File): Promise<string> => {
    const ext = file.name.includes('.') ? file.name.substring(file.name.lastIndexOf('.')) : '.jpg'

    let policyRes
    try {
      policyRes = await imageApi.uploadPolicy(ext)
    } catch (e: any) {
      const detail = e?.response?.data?.message || e?.message || '未知错误'
      throw new Error(`获取上传策略失败: ${detail}`)
    }

    const policy = policyRes.data?.data
    if (!policy) throw new Error('获取上传策略失败: 服务器返回数据异常')

    const fd = new FormData()
    fd.append('OSSAccessKeyId', policy.accessId)
    fd.append('policy', policy.policy)
    fd.append('signature', policy.signature)
    fd.append('key', policy.key)
    fd.append('success_action_status', '200')
    fd.append('file', file)

    const controller = new AbortController()
    const timer = window.setTimeout(() => controller.abort(), OSS_DIRECT_TIMEOUT_MS)
    let ossRes: Response | null = null
    try {
      ossRes = await fetch(policy.host, { method: 'POST', body: fd, signal: controller.signal })
    } catch (e: any) {
      console.warn('[OSS Upload] 直传失败，改用服务器中转', e)
      return uploadThroughServer(file)
    } finally {
      window.clearTimeout(timer)
    }

    if (!ossRes.ok) {
      const body = await ossRes.text().catch(() => '')
      console.error(`[OSS Upload] HTTP ${ossRes.status}: ${body}`)
      console.warn('[OSS Upload] 直传返回异常状态，改用服务器中转')
      return uploadThroughServer(file)
    }
    return policy.url
  },
}

export interface OssPolicy {
  host: string
  accessId: string
  policy: string
  signature: string
  key: string
  url: string
  expireMs: number
}

export const musicApi = {
  parse: (url: string, text?: string) => api.post('/music/parse', { url, text: text || '' }),
  lyrics: (url: string, title: string, artist: string) => api.post('/music/lyrics', { url, title, artist }),
}

export const supportApi = {
  images: () => api.get('/support-images'),
  uploadImage: (type: string, file: File) => {
    const form = new FormData()
    form.append('type', type)
    form.append('file', file)
    return api.post('/admin/support-images', form)
  },
}

export type SuggestionStatus = 'PENDING' | 'READ' | 'RESOLVED'

export interface SuggestionReply {
  id: number
  suggestionId: number
  parentReplyId: number | null
  rootReplyId: number | null
  authorUserId: number
  authorName: string
  authorAvatar: string | null
  authorRole: 'USER' | 'ADMIN' | string
  replyToUserName: string | null
  content: string
  createdAt: string
  replies: SuggestionReply[]
}

export interface SuggestionItem {
  id: number
  userId: number
  userName: string
  userAvatar: string | null
  content: string
  status: SuggestionStatus | string
  createdAt: string
  updatedAt: string
  replyCount: number
  replies: SuggestionReply[]
}

export const suggestionApi = {
  submit: (content: string) => api.post('/suggestions', { content }),
  myList: (page = 1, size = 20) => api.get('/suggestions/mine', { params: { page, size } }),
  adminList: (page = 1, size = 20, status?: string) =>
    api.get('/suggestions/admin', { params: { page, size, ...(status && status !== 'ALL' ? { status } : {}) } }),
  get: (id: number) => api.get(`/suggestions/${id}`),
  addReply: (id: number, content: string, parentReplyId?: number | null) =>
    api.post(`/suggestions/${id}/replies`, { content, ...(parentReplyId != null ? { parentReplyId } : {}) }),
  deleteReply: (id: number, replyId: number) => api.delete(`/suggestions/${id}/replies/${replyId}`),
  updateStatus: (id: number, status: SuggestionStatus) => api.put(`/suggestions/${id}/status`, { status }),
}
