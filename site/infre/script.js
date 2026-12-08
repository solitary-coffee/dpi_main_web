document.addEventListener('DOMContentLoaded', function() {
    import('/site-menu-a11y.js').then(({ setupSiteMenu }) => setupSiteMenu());
    
    // --- ① メニュー開閉機能 ---
    const menuToggleBtn = document.getElementById('menu-toggle-btn');
    const sidebar = document.querySelector('.sidebar');
    const overlay = document.querySelector('.overlay');
    if (menuToggleBtn && sidebar && overlay) {
        menuToggleBtn.addEventListener('click', () => {
            sidebar.classList.toggle('open');
            overlay.classList.toggle('open');
        });
        overlay.addEventListener('click', () => {
            sidebar.classList.remove('open');
            overlay.classList.remove('open');
        });
    }

    // --- ③ アコーディオン機能 ---
    const commandTriggers = document.querySelectorAll('.command-trigger');
    if (commandTriggers.length > 0) {
        commandTriggers.forEach(trigger => {
            trigger.addEventListener('click', function() {
                this.classList.toggle('active');
                const content = this.nextElementSibling;
                if (content.style.maxHeight) {
                    content.style.maxHeight = null;
                } else {
                    content.style.maxHeight = content.scrollHeight + "px";
                }
            });
        });
    }

    // --- ⑤ 詳細ページの単一画像クリック切り替えギャラリー機能 ---
    const mainDisplayImage = document.getElementById('main-display-image');
    if (mainDisplayImage) {
        const imageList = [
            { src: '../images/eew-sample1.png', alt: '緊急地震速報のサンプル画面1' },
            { src: '../images/eew-sample2.png', alt: '緊急地震速報のサンプル画面2' },
            { src: '../images/eew-sample3.png', alt: '緊急地震速報のサンプル画面3' }
        ];
        let currentImageIndex = 0;
        const imageCaption = document.querySelector('.image-caption');
        const nextBtn = document.querySelector('.next-btn-onpage');
        const prevBtn = document.querySelector('.prev-btn-onpage');

        function updateImageDisplay() {
            if (currentImageIndex >= imageList.length) { currentImageIndex = 0; }
            if (currentImageIndex < 0) { currentImageIndex = imageList.length - 1; }
            mainDisplayImage.src = imageList[currentImageIndex].src;
            mainDisplayImage.alt = imageList[currentImageIndex].alt;
            imageCaption.textContent = imageList[currentImageIndex].alt;
        }
        updateImageDisplay();
        nextBtn.addEventListener('click', function() {
            currentImageIndex++;
            updateImageDisplay();
        });
        prevBtn.addEventListener('click', function() {
            currentImageIndex--;
            updateImageDisplay();
        });
    }

    // --- ⑥ 運用構成ページの単一画像ライトボックス機能（タップ・クリックで拡大。図が細かいので、拡大中はスクロールで全体を見られる） ---
    const singleLightboxTrigger = document.querySelector('.lightbox-trigger');
    const modal = document.getElementById('lightbox-modal');
    const modalImage = document.getElementById('modal-image');
    const captionText = document.getElementById('caption');
    if (singleLightboxTrigger && modal && modalImage && captionText) {
        const closeBtn = modal.querySelector('.close-btn');
        const close = () => {
            modal.hidden = true;
            document.body.classList.remove('lightbox-open');
            singleLightboxTrigger.focus();
        };
        singleLightboxTrigger.addEventListener('click', function(e) {
            e.preventDefault();
            modalImage.src = this.href;
            modalImage.alt = this.querySelector('img').alt;
            captionText.textContent = this.querySelector('img').alt;
            modal.hidden = false;
            document.body.classList.add('lightbox-open');
            closeBtn.focus();
        });
        closeBtn.addEventListener('click', close);
        modal.addEventListener('click', (e) => {
            if (e.target === modal || e.target.classList.contains('lightbox-scroll')) close();
        });
        // 画像をタップすると、画面幅に合わせる／元の大きさを切り替える
        modalImage.addEventListener('click', () => modal.classList.toggle('zoomed'));
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && !modal.hidden) close();
        });
    }

}); 