import { ElementRef, QueryList, SecurityContext } from '@angular/core';
import { of } from 'rxjs';
import { PostsComponent } from './posts.component';
import { DataService } from '../../services/data.service';
import { MatDialog } from '@angular/material/dialog';
import { DomSanitizer } from '@angular/platform-browser';
import { IPost } from '../../interfaces/post';

describe('PostsComponent', () => {
  function makeSanitizer(): DomSanitizer {
    // Mimic Angular's HTML sanitizer closely enough to assert stripping:
    // drop <script> blocks and inline on* event-handler attributes.
    return {
      sanitize: (_ctx: SecurityContext, v: string | null) =>
        (v ?? '')
          .replace(/<script[\s\S]*?<\/script>/gi, '')
          .replace(/\son\w+="[^"]*"/gi, ''),
    } as unknown as DomSanitizer;
  }

  function createComponent(
    sanitizer: DomSanitizer = makeSanitizer(),
    dataServiceStub: DataService = { getObservableData: () => of([]) } as unknown as DataService,
  ): PostsComponent {
    const dialogStub = {} as MatDialog;
    return new PostsComponent(dataServiceStub, dialogStub, sanitizer);
  }

  function fakeContentEls(
    entries: { postId: number; scrollHeight: number; clientHeight: number }[],
  ): QueryList<ElementRef<HTMLElement>> {
    const elements = entries.map((e) => ({
      nativeElement: {
        dataset: { postId: String(e.postId) },
        scrollHeight: e.scrollHeight,
        clientHeight: e.clientHeight,
      },
    }));
    return { forEach: (cb: (el: unknown) => void) => elements.forEach(cb) } as unknown as QueryList<ElementRef<HTMLElement>>;
  }

  describe('collapse/expand for long posts', () => {
    it('marks a post overflowing when its content exceeds the collapsed height', () => {
      const component = createComponent();
      component.postContentEls = fakeContentEls([{ postId: 1, scrollHeight: 500, clientHeight: 300 }]);

      component.ngAfterViewChecked();

      expect(component.isOverflowing(1)).toBe(true);
    });

    it('does not mark a post overflowing when its content fits within the collapsed height', () => {
      const component = createComponent();
      component.postContentEls = fakeContentEls([{ postId: 1, scrollHeight: 200, clientHeight: 300 }]);

      component.ngAfterViewChecked();

      expect(component.isOverflowing(1)).toBe(false);
    });

    it('toggleExpand flips isExpanded for that post only, not others', () => {
      const component = createComponent();

      component.toggleExpand(1);

      expect(component.isExpanded(1)).toBe(true);
      expect(component.isExpanded(2)).toBe(false);

      component.toggleExpand(1);

      expect(component.isExpanded(1)).toBe(false);
    });

    it('keeps the previously-known overflow state for an expanded post instead of re-measuring (max-height:none while expanded means scrollHeight===clientHeight, which would otherwise look like it stopped overflowing)', () => {
      const component = createComponent();
      component.postContentEls = fakeContentEls([{ postId: 1, scrollHeight: 500, clientHeight: 300 }]);
      component.ngAfterViewChecked();
      component.toggleExpand(1);

      component.postContentEls = fakeContentEls([{ postId: 1, scrollHeight: 300, clientHeight: 300 }]);
      component.ngAfterViewChecked();

      expect(component.isOverflowing(1)).toBe(true);
    });

    it('is a no-op before the view children are available', () => {
      const component = createComponent();
      component.postContentEls = undefined as unknown as QueryList<ElementRef<HTMLElement>>;

      expect(() => component.ngAfterViewChecked()).not.toThrow();
    });

    it('isOverflowing/isExpanded are false for an undefined post id', () => {
      const component = createComponent();

      expect(component.isOverflowing(undefined)).toBe(false);
      expect(component.isExpanded(undefined)).toBe(false);
    });
  });

  describe('safeHtml sanitization (stored-XSS guard)', () => {
    it('routes post HTML through DomSanitizer.sanitize with SecurityContext.HTML (not bypassSecurityTrustHtml)', () => {
      const sanitizer = makeSanitizer();
      const sanitizeSpy = spyOn(sanitizer, 'sanitize').and.callThrough();
      const component = createComponent(sanitizer);

      component.safeHtml('<b>hi</b>');

      expect(sanitizeSpy).toHaveBeenCalledWith(SecurityContext.HTML, '<b>hi</b>');
    });

    it('strips a script/onerror payload from post text', () => {
      const component = createComponent();

      const out = component.safeHtml('<img src=x onerror="steal()"><script>evil()</script>ok');

      expect(out).not.toContain('<script');
      expect(out).not.toContain('onerror=');
      expect(out).toContain('ok');
    });
  });

  describe('addLike', () => {
    function post(likesOwners: string, likes: number) {
      return { id: 5, likes, likesOwners } as unknown as IPost;
    }

    it('toggles the like through PATCH /posts/:id/like with no post body (the plain post PATCH is staff-only)', () => {
      const dataService = jasmine.createSpyObj('DataService', ['patchData', 'getObservableData']);
      dataService.patchData.and.returnValue(of({ body: { likes: 1, likesOwners: '9' } }));
      const component = createComponent(makeSanitizer(), dataService);
      component.userId = 9;

      component.addLike(post('', 0));

      expect(dataService.patchData).toHaveBeenCalledWith('/posts/5/like');
    });

    it('applies the server-side result to the post', () => {
      const dataService = jasmine.createSpyObj('DataService', ['patchData', 'getObservableData']);
      dataService.patchData.and.returnValue(of({ body: { likes: 2, likesOwners: '3|9' } }));
      const component = createComponent(makeSanitizer(), dataService);
      component.userId = 9;
      const p = post('3', 1);

      component.addLike(p);

      expect(p.likes).toBe(2);
      expect(p.likesOwners).toBe('3|9');
    });
  });
});
