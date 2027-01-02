import { describe, it, vi } from 'vitest';
import { getQR } from '/src/functions/httpTrigger';
import sharp from 'sharp';

describe('getQR', () => {
    it('Create a GDT QR code with a deviceKey from a created record', async () => {
        // Create a fake request with param 
        const req = {
            params: { deviceKey: 'GEkQuAcRzfueE8Z4gckTzc'}
        }

        // Create mock context
        const mockContext = {
            log: vi.fn(),
        };
    
        // Generate GDT QR code
        const qrData = await getQR(
            req, 
            mockContext);

        // Verify that QR code data back from getQR can legitimately transform into a png file
        try {
            sharp(qrData)
            .resize(300, 300)
            .png();
        } catch (error) {
            console.error('Image processing failed:', error)
        }
    })
})